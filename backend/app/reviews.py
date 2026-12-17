"""Analyst feedback rules (Scope B): reason codes, blind-round visibility, revisions and conflicts."""
from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from .config import settings
from .db import iso
from .models import Alert, Feedback, ReviewRound, User

RESOLVED = ("Confirmed Threat", "False Positive")
CLASSIFICATIONS = ("Confirmed Threat", "False Positive", "Needs Investigation")
REASONS = {  # B-CL-02
    "Confirmed Threat": ["Confirmed malicious", "Policy violation", "Other"],
    "False Positive": ["Known scanner", "Internal admin tool", "Authorised test", "Other"],
    "Needs Investigation": ["Insufficient context", "Other"],
}
CONFIDENCE = ("Low", "Medium", "High")
HOLDOUT = lambda: settings.params["imports"]["holdout_batch"]  # noqa: E731


def round_for(db: Session, alert: Alert) -> ReviewRound | None:
    if not alert.batch_label:
        return None
    return db.scalar(select(ReviewRound).where(ReviewRound.batch_label == alert.batch_label))


def visible_clause(viewer: User):
    """B-SF-03 / B04-FR09: in an open round, other reviewers' decisions stay hidden from everyone."""
    return or_(Feedback.analyst_id == viewer.id, Feedback.round_id.is_(None), ReviewRound.status == "Closed")


def visible_feedback(db: Session, viewer: User, alert_ids: Iterable[int]) -> dict[int, list[Feedback]]:
    ids = list(alert_ids)
    out: dict[int, list[Feedback]] = defaultdict(list)
    for start in range(0, len(ids), 500):
        rows = db.scalars(
            select(Feedback).outerjoin(ReviewRound, Feedback.round_id == ReviewRound.id)
            .where(Feedback.alert_id.in_(ids[start:start + 500]), visible_clause(viewer))
            .order_by(Feedback.created_at, Feedback.id))
        for row in rows:
            out[row.alert_id].append(row)
    return out


def outcome(records: list[Feedback]) -> dict:
    """The alert's current outcome from the records the viewer may see (oldest first).
    Each analyst counts once (their latest record); a resolved decision beats Needs Investigation;
    Confirmed Threat against False Positive is Conflicting until adjudicated or aligned (B-FH-02)."""
    latest: dict[int, Feedback] = {}
    adjudication: Feedback | None = None
    for record in records:
        if record.record_type == "Adjudication":
            adjudication = record
        else:
            latest[record.analyst_id] = record
    key = lambda r: (r.created_at, r.id)  # noqa: E731
    if adjudication and all(key(r) <= key(adjudication) for r in latest.values()):
        return {"label": adjudication.classification, "conflicting": False, "record": adjudication}
    resolved = [r for r in latest.values() if r.classification in RESOLVED]
    if len({r.classification for r in resolved}) > 1:
        return {"label": "Conflicting", "conflicting": True, "record": None}
    if resolved:
        return {"label": resolved[0].classification, "conflicting": False, "record": max(resolved, key=key)}
    if latest:
        return {"label": "Needs Investigation", "conflicting": False, "record": max(latest.values(), key=key)}
    return {"label": "Unclassified", "conflicting": False, "record": None}


def record_row(record: Feedback, alert: Alert | None = None) -> dict:
    row = {
        "id": record.id, "alert_id": record.alert_id, "alert_ref": f"#{record.alert_id}",
        "analyst": record.analyst_username, "classification": record.classification, "reason_code": record.reason_code,
        "notes": record.notes, "confidence": record.confidence, "type": record.record_type, "revision_of": record.revision_of,
        "round": record.review_round.label if record.review_round else "Live", "simulated": record.simulated,
        "time": iso(record.created_at),
    }
    if alert is not None:
        row["signature"] = alert.signature
    return row


def validate(classification: str, reason_code: str, notes: str, confidence: str | None) -> str | None:
    if classification not in CLASSIFICATIONS:
        return "Choose Confirmed Threat, False Positive or Needs Investigation."
    if reason_code not in REASONS[classification]:
        return f"Choose a reason code for {classification}: {', '.join(REASONS[classification])}."
    if reason_code == "Other" and not notes.strip():
        return "Add a note when the reason code is Other."
    if confidence is not None and confidence not in CONFIDENCE:
        return "Analyst confidence must be Low, Medium or High."
    if len(notes) > 4000:
        return "Notes can be at most 4,000 characters."
    return None
