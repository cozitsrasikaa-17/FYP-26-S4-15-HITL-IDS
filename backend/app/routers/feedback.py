"""Feedback History across alerts (B-FH-01, B-FH-02). Blind-round rules apply to every view."""
from __future__ import annotations

from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db
from ..deps import ANALYSTS, require_roles
from ..errors import ApiError
from ..models import Alert, Feedback, ReviewRound, User
from ..reviews import CLASSIFICATIONS, outcome, record_row, visible_clause, visible_feedback
from .alerts import parse_time

router = APIRouter(prefix="/api/feedback", tags=["feedback"])


@router.get("")
def feedback_history(
    page: int = Query(1, ge=1), page_size: int = Query(25, ge=5, le=100),
    analyst: str | None = None, classification: str | None = None, round_label: str | None = Query(None, alias="round"),
    start: str | None = Query(None, alias="from"), end: str | None = Query(None, alias="to"),
    conflicting: bool = False, alert_id: int | None = None,
    user: User = Depends(require_roles(*ANALYSTS)), db: Session = Depends(get_db),
) -> dict:
    stmt = (select(Feedback).outerjoin(ReviewRound, Feedback.round_id == ReviewRound.id).where(visible_clause(user)))
    if analyst:
        stmt = stmt.where(Feedback.analyst_username == analyst.lower())
    if classification:
        if classification not in CLASSIFICATIONS:
            raise ApiError(400, "invalid_input", "Unknown classification.")
        stmt = stmt.where(Feedback.classification == classification)
    if round_label:
        stmt = stmt.where(Feedback.round_id.is_(None)) if round_label == "Live" else stmt.where(ReviewRound.label == round_label)
    if alert_id is not None:
        stmt = stmt.where(Feedback.alert_id == alert_id)
    start_t, end_t = parse_time(start, "from"), parse_time(end, "to")
    if start_t:
        stmt = stmt.where(Feedback.created_at >= start_t)
    if end_t:
        stmt = stmt.where(Feedback.created_at < end_t)
    if conflicting:
        if user.role != "lead":
            raise ApiError(403, "access_denied", "Only a Senior Analyst / SOC Lead can filter Conflicting alerts.")
        alert_ids = list(db.scalars(stmt.with_only_columns(Feedback.alert_id).distinct()))
        visible = visible_feedback(db, user, alert_ids)
        stmt = stmt.where(Feedback.alert_id.in_([i for i in alert_ids if outcome(visible.get(i, []))["conflicting"]] or [-1]))
    daily = decisions_per_day(db, user, stmt, start_t, end_t)
    stmt = stmt.order_by(Feedback.created_at.desc(), Feedback.id.desc())
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
    rows = list(db.scalars(stmt.offset((page - 1) * page_size).limit(page_size)))
    alerts = {a.id: a for a in db.scalars(select(Alert).where(Alert.id.in_({r.alert_id for r in rows})))} if rows else {}
    analysts = sorted({name for (name,) in db.execute(
        select(Feedback.analyst_username).outerjoin(ReviewRound, Feedback.round_id == ReviewRound.id)
        .where(visible_clause(user)).distinct())})
    rounds = ["Live"] + [label for (label,) in db.execute(select(ReviewRound.label).order_by(ReviewRound.id))]
    from ..flags import excluded_feedback_ids
    flagged = excluded_feedback_ids(db)  # flagged records stay visible, with a Flagged tag (wireframe 39)
    return {"items": [{**record_row(r, alerts.get(r.alert_id)), "flagged": r.id in flagged} for r in rows], "page": page, "page_size": page_size,
            "total": total, "total_pages": max(1, -(-total // page_size)), "analysts": analysts, "rounds": rounds,
            "daily": daily}


def decisions_per_day(db: Session, user: User, stmt, start: datetime | None, end: datetime | None) -> list[dict]:
    """Wireframe 24 chart: visible decisions per UTC day by classification, and how many of them are on alerts that
    are Conflicting now. The filtered date range is used (up to 62 days); without one, the 7 days up to the latest
    matching decision."""
    last = db.scalar(stmt.with_only_columns(func.max(Feedback.created_at)).order_by(None))
    if last is None:
        return []
    last_day = ((end - timedelta(seconds=1)) if end else last).date()
    first_day = start.date() if start else last_day - timedelta(days=6)
    first_day = max(first_day, last_day - timedelta(days=61))
    since = datetime.combine(first_day, datetime.min.time())
    until = datetime.combine(last_day + timedelta(days=1), datetime.min.time())
    rows = db.execute(stmt.with_only_columns(Feedback.created_at, Feedback.classification, Feedback.alert_id)
                      .where(Feedback.created_at >= since, Feedback.created_at < until).order_by(None)).all()
    visible = visible_feedback(db, user, {alert_id for _, _, alert_id in rows})
    conflicting = {alert_id for alert_id, items in visible.items() if outcome(items)["conflicting"]}
    days = {first_day + timedelta(days=n): {c: 0 for c in CLASSIFICATIONS} | {"conflicting": 0}
            for n in range((last_day - first_day).days + 1)}
    for created, classification, alert_id in rows:
        day = days[created.date()]
        day[classification] += 1
        day["conflicting"] += alert_id in conflicting
    return [{"day": day.isoformat(), **counts} for day, counts in days.items()]
