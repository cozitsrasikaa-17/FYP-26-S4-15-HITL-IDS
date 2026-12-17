"""Scoring Weights (System Admin, C-SC-02, P-10, PUM 4.13.1). S_base = 100 × (w1·mapped severity + w2·category weight
+ w3·recurrence). Each weight is between 0 and 1 and the three add up to 1.0. A save adds a new version that applies only
to alerts imported afterwards; alerts already imported keep their S_base and the version they used. Locked after the
evaluation freeze."""
from __future__ import annotations

import os

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db, iso
from ..deps import ADMIN, audit, require_roles
from ..errors import ApiError
from ..models import Alert, ImportBatch, User, WeightVersion

router = APIRouter(prefix="/api/weights", tags=["weights"])
NAMES = {"severity": "w1 Original severity", "category": "w2 Category weight", "recurrence": "w3 Recurrence"}
MAX_PREVIEW_ALERTS = 20000


class WeightsIn(BaseModel):
    severity: float
    category: float
    recurrence: float
    version: str  # the version the page was showing; a newer save in between is refused


def config_frozen() -> bool:
    flag = os.environ.get("TK_CONFIG_FROZEN", "").strip().lower()
    if flag:
        return flag in ("1", "true", "yes", "on")
    return bool(settings.params.get("evaluation", {}).get("config_frozen", False))


def _split(w: WeightVersion) -> str:
    return f"{w.severity:.2f} / {w.category:.2f} / {w.recurrence:.2f}"


def check(body: WeightsIn) -> dict:
    values = {"severity": body.severity, "category": body.category, "recurrence": body.recurrence}
    for key, value in values.items():
        if not 0 <= value <= 1:
            raise ApiError(400, "weight_range", f"{NAMES[key]} must be between 0 and 1 (it is {value:g}).")
    total = round(sum(values.values()), 6)
    if abs(total - 1.0) > 1e-6:
        raise ApiError(400, "weight_sum", f"The three weights must add up to 1.0; they add up to {total:g}.")
    return {k: round(v, 4) for k, v in values.items()}


@router.get("")
def read_weights(_admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> dict:
    versions = list(db.scalars(select(WeightVersion).order_by(WeightVersion.id.desc())))
    counts = dict(db.execute(select(Alert.weights_version, func.count()).group_by(Alert.weights_version)).all())
    last = db.scalar(select(ImportBatch).order_by(ImportBatch.id.desc()).limit(1))
    factors = []
    if last:
        factors = [[round(s, 4), round(c, 4), round(r, 4)] for s, c, r in db.execute(
            select(Alert.severity_factor, Alert.category_factor, Alert.recurrence_factor)
            .where(Alert.import_id == last.id).limit(MAX_PREVIEW_ALERTS))]
    current = versions[0] if versions else None
    return {
        "current": {"version": current.version, **current.weights, "created_by": current.created_by,
                    "created_at": iso(current.created_at)} if current else None,
        "versions": [{"version": v.version, **v.weights, "created_by": v.created_by, "created_at": iso(v.created_at),
                      "alerts": counts.get(v.version, 0), "current": v is current} for v in versions],
        "frozen": config_frozen(),
        # Factors (mapped severity, category weight, recurrence) of the last import, so the page can show its S_base
        # distribution under the saved weights and under unsaved values without another request.
        "last_import": {"id": last.id, "file_name": last.file_name, "imported_at": iso(last.imported_at),
                        "weights_version": last.weights_version, "alerts": len(factors), "factors": factors} if last else None,
    }


@router.post("", status_code=201)
def save_weights(body: WeightsIn, admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> dict:
    if config_frozen():
        audit(db, "Weights change refused", user=admin, detail="Configuration is frozen for the formal evaluation")
        db.commit()
        raise ApiError(409, "config_frozen", "The evaluation configuration is frozen, so the scoring weights cannot be "
                       "changed until the evaluation is complete.")  # C-SC-02
    values = check(body)
    current = db.scalar(select(WeightVersion).order_by(WeightVersion.id.desc()).limit(1))
    if current and body.version != current.version:
        raise ApiError(409, "stale_version", f"Weights {current.version} were saved since you opened this page. "
                       "Reload to see them before saving.")
    if current and all(abs(getattr(current, k) - v) < 1e-9 for k, v in values.items()):
        raise ApiError(400, "no_changes", "These are the saved weights already; nothing to save.")
    number = 1 + max((int(v[1:]) for v in db.scalars(select(WeightVersion.version)) if v[1:].isdigit()), default=0)
    saved = WeightVersion(version=f"w{number}", created_by=admin.username, **values)
    db.add(saved)
    db.flush()
    audit(db, "Scoring weights saved", user=admin, target=saved.version, before=current.version if current else None,
          after=saved.version, detail=f"{_split(saved)} (was {_split(current) if current else '—'}) · applies to new imports only")
    db.commit()
    return {"version": saved.version, **saved.weights, "created_by": saved.created_by, "created_at": iso(saved.created_at)}
