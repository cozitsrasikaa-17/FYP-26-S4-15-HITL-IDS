"""Checkpoints, model versions and batch rankings (System Admin), and the model status everyone sees."""
from __future__ import annotations

import csv
import io
import json

from fastapi import APIRouter, Depends
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db, iso, utcnow
from ..deps import ADMIN, EVERYONE, audit, require_roles
from ..errors import ApiError
from ..learning import activate, active_model, confusion, create_checkpoint, eligible_labels, integrity, model_status, train
from ..models import (Alert, BatchRanking, Checkpoint, Feedback, ModelVersion, RankingEntry, User)

router = APIRouter(prefix="/api", tags=["learning"])


class RankIn(BaseModel):
    batch: str


def checkpoint_row(c: Checkpoint) -> dict:
    return {"id": c.id, "version": c.version, "cutoff": iso(c.cutoff), "labels": c.labels,
            "confirmed_threat": c.confirmed_threat, "false_positive": c.false_positive, "excluded": json.loads(c.excluded),
            "meets_minimum": c.labels >= settings.params["learning"]["min_labels"] and c.confirmed_threat > 0 and c.false_positive > 0}


def model_row(m: ModelVersion) -> dict:
    metrics = json.loads(m.metrics or "{}")
    if metrics:
        metrics["confusion"] = confusion(metrics)
    return {"integrity": integrity(m), "checkpoint_labels": m.checkpoint.labels, "trained_at": iso(m.created_at),"id": m.id, "version": m.version, "checkpoint": m.checkpoint.version, "cutoff": iso(m.checkpoint.cutoff),
            "status": m.status, "reason": m.reason, "train_labels": m.train_labels, "validation_labels": m.validation_labels,
            "metrics": metrics, "parameters": json.loads(m.parameters or "{}"),
            "sha256": m.sha256, "active": m.active, "activated_at": iso(m.activated_at), "created_at": iso(m.created_at),
            "can_activate": m.status == "Validated" and not m.active and m.activated_at is None,
            "can_restore": m.status == "Validated" and not m.active and m.activated_at is not None}


@router.get("/model/status")
def status(_user: User = Depends(require_roles(*EVERYONE)), db: Session = Depends(get_db)) -> dict:
    return model_status(db)


# ---------------------------------------------------------------- checkpoints

@router.get("/checkpoints")
def list_checkpoints(_admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> dict:
    runs: dict[int, list[ModelVersion]] = {}
    for m in db.scalars(select(ModelVersion).order_by(ModelVersion.id)):
        runs.setdefault(m.checkpoint_id, []).append(m)
    items = []
    for c in db.scalars(select(Checkpoint).order_by(Checkpoint.id.desc())):
        row = checkpoint_row(c)
        # What training on this snapshot gave (wireframe 36: grey = the run did not give a validated model).
        row["runs"] = [{"version": m.version, "status": m.status, "active": m.active} for m in runs.get(c.id, [])]
        items.append(row)
    _labels, waiting = eligible_labels(db, utcnow())  # what a checkpoint taken now would leave out
    return {"items": items, "minimum_labels": settings.params["learning"]["min_labels"], "now_excluded": waiting}


@router.post("/checkpoints", status_code=201)
def new_checkpoint(admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> dict:
    """Create checkpoint = the System Admin authorises a snapshot and runs training on it in one action
    (B-RP-03, C-LN-01 "when the System Admin runs training", C04-FR01 "at an authorised checkpoint"; wireframes 33 and 36
    show training as part of the checkpoint). Below P-01 or with one class, no model is trained and the reason is kept
    (C04-FR06). The new model is never activated here: activation stays a separate step (C-LN-02)."""
    c = create_checkpoint(db, admin)
    audit(db, "Checkpoint created", user=admin, target=c.version, after=c.version,
          detail=f"{c.labels} eligible labels · {c.confirmed_threat} Confirmed Threat · {c.false_positive} False Positive · cutoff {iso(c.cutoff)}")
    run = train(db, c, admin)
    audit(db, "Model trained" if run.version else "Training refused", user=admin, target=run.version or c.version,
          after=run.version, detail=f"Checkpoint {c.version} · {run.status}{' · ' + run.reason if run.reason else ''}")
    db.commit()
    db.refresh(run)
    return {**checkpoint_row(c), "model": model_row(run)}


# ---------------------------------------------------------------- models

@router.get("/models")
def list_models(_admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> dict:
    runs = db.scalars(select(ModelVersion).order_by(ModelVersion.id.desc()))
    return {"items": [model_row(m) for m in runs], "status": model_status(db), "gate": settings.params["learning"]}


@router.get("/models/{model_id}")
def candidate(model_id: int, _admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> dict:
    """Model Candidate Activation (wireframe 33): the run, the active model to compare with, and how many alerts
    activation would re-score."""
    run = db.get(ModelVersion, model_id)
    if run is None:
        raise ApiError(404, "not_found", "No such model.")
    current = active_model(db)
    return {"model": model_row(run), "active": model_row(current) if current and current.id != run.id else None,
            "rescore_alerts": db.scalar(select(func.count()).select_from(Alert)), "gate": settings.params["learning"],
            "status": model_status(db)}


def _activate(model_id: int, admin: User, db: Session, restore: bool) -> dict:
    run = db.get(ModelVersion, model_id)
    if run is None:
        raise ApiError(404, "not_found", "No such model.")
    previous = active_model(db)
    before = previous.version if previous else "Baseline"
    try:
        summary = activate(db, run, restore=restore)
    except ApiError as failure:
        db.rollback()
        audit(db, "Activation refused", user=admin, target=run.version, detail=failure.message)
        db.commit()
        raise
    audit(db, "Model restored" if restore else "Model activated", user=admin, target=run.version, before=before, after=run.version,
          detail=f"Hash check passed · checkpoint {run.checkpoint.version} · Rose {summary['rose']} · Fell {summary['fell']} · {summary['open_moved']} of {summary['open_alerts']} open alerts moved ≥5 points")
    db.commit()
    return {"model": model_row(run), "summary": summary}


@router.post("/models/{model_id}/activate")
def activate_model(model_id: int, admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> dict:
    return _activate(model_id, admin, db, restore=False)


@router.get("/models/{model_id}/artifact.json")
def model_artifact(model_id: int, _admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> Response:
    """The stored tree exactly as saved, for audit; its SHA-256 is in the X-SHA256 header."""
    run = db.get(ModelVersion, model_id)
    if run is None or run.artifact is None:
        raise ApiError(404, "not_found", "This training run has no stored model.")
    return Response(run.artifact.data, media_type="application/json", headers={
        "X-SHA256": run.artifact.sha256, "Content-Disposition": f'attachment; filename="{run.version}.json"'})


@router.post("/models/{model_id}/restore")
def restore_model(model_id: int, admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> dict:
    return _activate(model_id, admin, db, restore=True)


# ---------------------------------------------------------------- batch rankings (WBS 8.8)

def ranking_row(db: Session, r: BatchRanking) -> dict:
    top = list(db.scalars(select(RankingEntry).where(RankingEntry.ranking_id == r.id).order_by(RankingEntry.rank).limit(20)))
    return {"id": r.id, "batch": r.batch_label, "model_version": r.model_version, "created_at": iso(r.created_at), "alerts": r.alerts,
            "top": [{"rank": e.rank, "alert_id": e.alert_id, "severity": e.severity, "s_base": e.s_base, "s_final": e.s_final} for e in top]}


@router.get("/rankings")
def list_rankings(_admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> dict:
    return {"items": [ranking_row(db, r) for r in db.scalars(select(BatchRanking).order_by(BatchRanking.id.desc()))]}


@router.post("/rankings", status_code=201)
def rank_batch(body: RankIn, admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> dict:
    """Record a batch's order under the active model before anyone reviews it (one tie-break, no overrides)."""
    batch = body.batch.strip().upper()
    if batch not in settings.params["imports"]["batches"] or batch == "B0":
        raise ApiError(400, "invalid_batch", "Choose a batch from B1 to B5 (B0 is the pilot).")
    alerts = list(db.scalars(select(Alert).where(Alert.batch_label == batch)
                             .order_by(Alert.s_final.desc(), Alert.event_time.desc(), Alert.id.desc())))
    if not alerts:
        raise ApiError(409, "empty_batch", f"Batch {batch} has no imported alerts.")
    reviewed = db.scalar(select(func.count()).select_from(Feedback).where(Feedback.alert_id.in_([a.id for a in alerts])))
    if reviewed:
        raise ApiError(409, "already_reviewed", f"Batch {batch} already has {reviewed} decision(s); it must be ranked before review.")
    run = active_model(db)
    ranking = BatchRanking(batch_label=batch, model_version=run.version if run else "baseline", created_by=admin.id, alerts=len(alerts))
    db.add(ranking)
    db.flush()
    db.add_all([RankingEntry(ranking_id=ranking.id, rank=i, alert_id=a.id, severity=a.severity, s_base=a.s_base, s_final=a.s_final)
                for i, a in enumerate(alerts, start=1)])
    audit(db, "Batch ranked", user=admin, target=batch, detail=f"{len(alerts)} alerts ranked by {ranking.model_version} before review")
    db.commit()
    return ranking_row(db, ranking)


@router.get("/rankings/{ranking_id}/export.csv")
def ranking_csv(ranking_id: int, _admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> Response:
    r = db.get(BatchRanking, ranking_id)
    if r is None:
        raise ApiError(404, "not_found", "No such ranking.")
    rows = db.execute(select(RankingEntry, Alert.signature, Alert.event_time).join(Alert, RankingEntry.alert_id == Alert.id)
                      .where(RankingEntry.ranking_id == r.id).order_by(RankingEntry.rank))
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(["rank", "alert_id", "event_time_utc", "severity", "s_base", "s_final", "model_version", "signature"])
    for entry, signature, when in rows:
        writer.writerow([entry.rank, entry.alert_id, iso(when), entry.severity, entry.s_base, entry.s_final, r.model_version,
                         ("'" + signature) if signature[:1] in "=+-@" else signature])
    return Response(buffer.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="ranking-{r.batch_label}-{r.model_version}.csv"'})
