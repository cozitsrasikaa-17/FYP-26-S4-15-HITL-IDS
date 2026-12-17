"""The queue order changes only when the analyst presses Refresh (C-AV-06, PUM 4.4.3, wireframes 13 and 14).

Each user keeps the time of the scoring their queue is ordered by (`users.queue_seen_at`). A model activation, restore
or baseline fallback re-scores every alert and adds priority records; until the user presses Refresh, their queue keeps
the order and scores recorded at their own time. Manual overrides still apply at once (a separate trigger in C-AV-06),
and new feedback never changes S_final. Alerts imported later have no earlier score and use their current one."""
from __future__ import annotations

from collections import defaultdict
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.orm import Session, aliased

from .config import settings
from .db import iso, utcnow
from .models import Alert, PriorityRecord, User

RESCORE_EVENTS = ("Model activated", "Model restored", "Baseline fallback")
SCORE_EVENTS = ("Imported", *RESCORE_EVENTS)


def _label(model_version: str | None) -> str:
    return f"model {model_version}" if model_version else "the baseline score"


def latest_rescore(db: Session) -> PriorityRecord | None:
    return db.scalar(select(PriorityRecord).where(PriorityRecord.event.in_(RESCORE_EVENTS))
                     .order_by(PriorityRecord.time.desc(), PriorityRecord.id.desc()).limit(1))


def seen_at(db: Session, user: User) -> datetime:
    """The scoring time this user's queue uses. A user who has never opened the queue starts with the current one."""
    if user.queue_seen_at is None:
        user.queue_seen_at = utcnow()
        db.commit()
    return user.queue_seen_at


def state(db: Session, user: User) -> dict:
    """Whether a newer scoring is waiting for this user's Refresh, and which models it goes from and to."""
    seen = seen_at(db, user)
    latest = latest_rescore(db)
    if latest is None or latest.time <= seen:
        return {"pending": False, "seen_at": iso(seen)}
    before = db.scalar(select(PriorityRecord).where(PriorityRecord.event.in_(RESCORE_EVENTS), PriorityRecord.time <= seen)
                       .order_by(PriorityRecord.time.desc(), PriorityRecord.id.desc()).limit(1))
    if before is None:  # only imports so far: the queue used the scores from import
        before = db.scalar(select(PriorityRecord).where(PriorityRecord.time <= seen)
                           .order_by(PriorityRecord.time.desc(), PriorityRecord.id.desc()).limit(1))
    return {"pending": True, "seen_at": iso(seen), "updated_at": iso(latest.time), "event": latest.event,
            "from_version": before.model_version if before else None, "to_version": latest.model_version,
            "from": _label(before.model_version if before else None), "to": _label(latest.model_version),
            "message": f"Priorities were updated to {_label(latest.model_version)}. The order changes only when you press Refresh."}


def frozen_scores(db: Session, seen: datetime):
    """Subquery: for each alert, the S_final of its latest score record at or before `seen`."""
    last = (select(PriorityRecord.alert_id, func.max(PriorityRecord.id).label("rid"))
            .where(PriorityRecord.event.in_(SCORE_EVENTS), PriorityRecord.time <= seen)
            .group_by(PriorityRecord.alert_id).subquery())
    record = aliased(PriorityRecord)
    return (select(last.c.alert_id, record.s_final.label("s_final"))
            .join(record, record.id == last.c.rid).subquery())


def frozen_rows(db: Session, seen: datetime, alert_ids: list[int]) -> dict[int, tuple[float, float | None, str | None]]:
    """(score at `seen`, the score before it, model) for the page's alerts, to show the old numbers and badges."""
    if not alert_ids:
        return {}
    rows: dict[int, list[PriorityRecord]] = defaultdict(list)
    for r in db.scalars(select(PriorityRecord).where(PriorityRecord.alert_id.in_(alert_ids), PriorityRecord.event.in_(SCORE_EVENTS),
                                                     PriorityRecord.time <= seen)
                        .order_by(PriorityRecord.alert_id, PriorityRecord.time.desc(), PriorityRecord.id.desc())):
        if len(rows[r.alert_id]) < 2:
            rows[r.alert_id].append(r)
    return {aid: (rs[0].s_final, rs[1].s_final if len(rs) > 1 else None, rs[0].model_version) for aid, rs in rows.items()}


def frozen_badges(score: float, before: float | None, model_version: str | None) -> list[dict]:
    """Rose / Fell as the queue showed them at the user's scoring time (other model badges belong to the new model)."""
    if model_version is None or before is None:
        return []
    change = round(score - before)
    threshold = settings.params["learning"]["change_points"]
    if change >= threshold:
        return [{"kind": "rose", "label": f"Rose +{change}"}]
    if change <= -threshold:
        return [{"kind": "fell", "label": f"Fell {change}"}]
    return []


def what_changed(db: Session, user: User, limit: int = 20) -> dict:
    """Alerts whose priority moved by the change threshold or more between the user's scoring and the latest one,
    newest alerts first (wireframe 13)."""
    info = state(db, user)
    seen = seen_at(db, user)
    frozen = frozen_scores(db, seen)
    threshold = settings.params["learning"]["change_points"]
    rows = db.execute(select(Alert.id, Alert.signature, Alert.event_time, frozen.c.s_final, Alert.s_final)
                      .join(frozen, frozen.c.alert_id == Alert.id)
                      .where(func.abs(Alert.s_final - frozen.c.s_final) >= threshold)
                      .order_by(Alert.event_time.desc(), Alert.id.desc())).all()
    changes = [{"alert_id": aid, "ref": f"#{aid}", "signature": sig, "event_time": iso(t), "before": round(old), "after": round(new),
                "change": round(new - old)} for aid, sig, t, old, new in rows]
    rose = sum(1 for c in changes if c["change"] > 0)
    return {**info, "threshold": threshold, "moved": len(changes), "rose": rose, "fell": len(changes) - rose,
            "largest_rise": max((c["change"] for c in changes), default=None),
            "largest_fall": min((c["change"] for c in changes), default=None),
            "items": changes[:limit]}


def refresh(db: Session, user: User) -> dict:
    """Apply the latest scoring to this user's queue."""
    latest = latest_rescore(db)
    user.queue_seen_at = utcnow()
    db.commit()
    return {"pending": False, "seen_at": iso(user.queue_seen_at),
            "message": f"Order updated to {_label(latest.model_version) if latest else 'the current scores'}"}


def frozen_order(stmt, seen: datetime, direction: str, db: Session):
    """Queue ordered by the scores at `seen` (override first, as in C-RP-04), ties newest first."""
    frozen = frozen_scores(db, seen)
    effective = func.coalesce(Alert.override_priority, frozen.c.s_final, Alert.s_final)
    stmt = stmt.outerjoin(frozen, frozen.c.alert_id == Alert.id)
    order = effective.asc() if direction == "asc" else effective.desc()
    return stmt.order_by(order, Alert.event_time.desc(), Alert.id.desc())



