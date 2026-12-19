"""Approved alert source (System Admin, A01-FR07) and its provenance fields (A01-FR08, NFR-INT-06): the source name,
the Security Onion and Suricata versions, the ruleset and the replay procedure. Each save adds a version (s1, s2, …) and an
audit entry with before → after. An import copies the current version onto its own record, so a later change never
rewrites the provenance of an earlier import."""
from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db, iso
from ..deps import ADMIN, audit, require_roles
from ..errors import ApiError
from ..models import ImportBatch, ImportSource, User

router = APIRouter(prefix="/api/import-source", tags=["import-source"])

DEFAULT_SOURCE = "Security Onion Import Node · Suricata EVE JSON"
FIELDS = (("source", 255, "Source name"), ("security_onion_version", 64, "Security Onion version"),
          ("suricata_version", 64, "Suricata version"), ("ruleset", 200, "Ruleset"),
          ("replay_procedure", 500, "Replay procedure"))


class SourceIn(BaseModel):
    version: str | None = None  # the version the page was showing; refused if someone saved in between
    source: str = ""
    security_onion_version: str = ""
    suricata_version: str = ""
    ruleset: str = ""
    replay_procedure: str = ""


def current_source(db: Session) -> dict:
    """The approved source in force now; before the first save it is the default name with no versions recorded."""
    row = db.scalar(select(ImportSource).order_by(ImportSource.id.desc()).limit(1))
    if row is None:
        return {"version": None, "source": DEFAULT_SOURCE, "security_onion_version": None, "suricata_version": None,
                "ruleset": None, "replay_procedure": None}
    return {"version": row.version, "source": row.source, "security_onion_version": row.security_onion_version,
            "suricata_version": row.suricata_version, "ruleset": row.ruleset, "replay_procedure": row.replay_procedure}


def describe(values: dict | None) -> str:
    if not values:
        return "—"
    parts = [values.get("source") or DEFAULT_SOURCE]
    for key, label in (("security_onion_version", "Security Onion"), ("suricata_version", "Suricata"), ("ruleset", "ruleset")):
        parts.append(f"{label} {values.get(key) or 'not recorded'}")
    return " · ".join(parts)


def clean(body: SourceIn) -> dict:
    out = {}
    for key, limit, label in FIELDS:
        value = " ".join((getattr(body, key) or "").split())  # one line; control characters and extra spaces removed
        if any(ord(ch) < 32 for ch in value):
            raise ApiError(400, "invalid_input", f"{label} cannot contain control characters.")
        if len(value) > limit:
            raise ApiError(400, "invalid_input", f"{label} can be at most {limit} characters.")
        out[key] = value or None
    if not out["source"]:
        raise ApiError(400, "source_required", "Enter the name of the approved alert source.")
    return out


@router.get("")
def read_source(_admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> dict:
    rows = list(db.scalars(select(ImportSource).order_by(ImportSource.id.desc())))
    counts = dict(db.execute(select(ImportBatch.source_version, func.count()).group_by(ImportBatch.source_version)).all())
    current = rows[0] if rows else None
    return {
        "current": current_source(db),
        "versions": [{"version": r.version, "source": r.source, "security_onion_version": r.security_onion_version,
                      "suricata_version": r.suricata_version, "ruleset": r.ruleset, "replay_procedure": r.replay_procedure,
                      "created_by": r.created_by, "created_at": iso(r.created_at), "imports": counts.get(r.version, 0),
                      "current": r is current} for r in rows],
    }


@router.post("", status_code=201)
def save_source(body: SourceIn, admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> dict:
    values = clean(body)
    before = current_source(db)
    if body.version != before["version"]:
        raise ApiError(409, "stale_version", "The approved source was saved by someone else since you opened this page. "
                       "Reload to see it before saving.")
    if all(before[k] == values[k] for k in values):
        raise ApiError(400, "no_changes", "These are the saved values already; nothing to save.")
    number = 1 + max((int(v[1:]) for v in db.scalars(select(ImportSource.version)) if v[1:].isdigit()), default=0)
    saved = ImportSource(version=f"s{number}", created_by=admin.username, **values)
    db.add(saved)
    db.flush()
    audit(db, "Import source saved", user=admin, target=saved.version, before=before["version"], after=saved.version,
          detail=f"{describe(values)} (was {describe(before)}) · applies to new imports only")
    db.commit()
    return {**current_source(db), "created_by": saved.created_by, "created_at": iso(saved.created_at)}
