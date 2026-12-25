"""Analytics overview (C-AN-01, wireframe 44) and My Profile review activity (wireframe 53).

Decisions saved in a round that is still open are left out of every figure, so analytics never
reveals other reviewers' choices (B-SF-03). Cards count each alert once by its latest outcome;
charts count review decisions, including revisions. One date range applies to both (C-AN-01):
to alert timestamps for the classification counts and to save times for review activity."""
from __future__ import annotations

from collections import Counter, defaultdict
from datetime import date, datetime, time, timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..db import get_db, iso, utcnow
from ..deps import ANALYSTS, EVERYONE, require_roles
from ..errors import ApiError
from ..models import Alert, Feedback, ImportBatch, ReviewRound, StatusChange, User
from ..reviews import outcome

router = APIRouter(prefix="/api/analytics", tags=["analytics"])
CLASSES = ("Confirmed Threat", "False Positive", "Needs Investigation")
CONFIDENCE = {"Low": 1, "Medium": 2, "High": 3}
MAX_DAYS = 92


def _included(db: Session, source: str) -> list[Feedback]:
    stmt = (select(Feedback).outerjoin(ReviewRound, Feedback.round_id == ReviewRound.id)
            .where(or_(Feedback.round_id.is_(None), ReviewRound.status == "Closed")))
    if source == "simulated":
        stmt = stmt.where(Feedback.simulated.is_(True))
    elif source == "real":
        stmt = stmt.where(Feedback.simulated.is_(False))
    return list(db.scalars(stmt.order_by(Feedback.created_at, Feedback.id)))


def _day(value: str | None, name: str) -> date | None:
    if not value:
        return None
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise ApiError(400, "invalid_input", f"{name} must be a date (YYYY-MM-DD).") from None


def alerts_in_days(db: Session, first: date | None, last: date | None) -> set[int] | None:
    """Ids of alerts whose timestamp falls on the chosen UTC days (both ends included); None when no range is set."""
    if first is None and last is None:
        return None
    stmt = select(Alert.id)
    if first is not None:
        stmt = stmt.where(Alert.event_time >= datetime.combine(first, time.min))
    if last is not None:
        stmt = stmt.where(Alert.event_time < datetime.combine(last + timedelta(days=1), time.min))
    return set(db.scalars(stmt))


def _minutes_to_review(db: Session, records: list[Feedback]) -> list[float]:
    """Minutes from the analyst setting the alert to In Review until their next decision on it."""
    if not records:
        return []
    alert_ids = {r.alert_id for r in records}
    starts: dict[tuple[int, int], list[datetime]] = defaultdict(list)
    for start in range(0, len(alert_ids), 500):
        chunk = list(alert_ids)[start:start + 500]
        for change in db.scalars(select(StatusChange).where(StatusChange.alert_id.in_(chunk), StatusChange.new == "In Review",
                                                            StatusChange.user_id.is_not(None))):
            starts[(change.alert_id, change.user_id)].append(change.time)
    previous: dict[tuple[int, int], datetime] = {}
    minutes = []
    for record in records:
        key = (record.alert_id, record.analyst_id)
        since = previous.get(key)
        candidates = [t for t in starts.get(key, []) if t <= record.created_at and (since is None or t > since)]
        if candidates and record.record_type != "Adjudication":
            minutes.append(round((record.created_at - max(candidates)).total_seconds() / 60, 1))
        previous[key] = record.created_at
    return minutes


@router.get("/overview")
def analytics_overview(source: str = Query("all", pattern="^(all|simulated|real)$"),
                       start: str | None = Query(None, alias="from"), end: str | None = Query(None, alias="to"),
                       _user: User = Depends(require_roles(*ANALYSTS)), db: Session = Depends(get_db)) -> dict:
    records = _included(db, source)
    open_rounds = [label for (label,) in db.execute(select(ReviewRound.label).where(ReviewRound.status == "Open"))]
    all_alerts = db.scalar(select(func.count()).select_from(Alert)) or 0
    first_event, last_event = db.execute(select(func.min(Alert.event_time), func.max(Alert.event_time))).one()
    first_day, last_day = _day(start, "from"), _day(end, "to")
    if first_day and last_day and first_day > last_day:
        raise ApiError(400, "invalid_input", "The start date must be before the end date.")
    in_range = alerts_in_days(db, first_day, last_day)
    total_alerts = all_alerts if in_range is None else len(in_range)

    # Cards: each alert once, by its latest outcome (C-AN-01); with a range, only alerts timestamped in it.
    by_alert: dict[int, list[Feedback]] = defaultdict(list)
    for r in records:
        if in_range is None or r.alert_id in in_range:
            by_alert[r.alert_id].append(r)
    labels = Counter(outcome(rs)["label"] for rs in by_alert.values())
    conflicting = labels["Conflicting"]
    cards = {"Confirmed Threat": labels["Confirmed Threat"], "False Positive": labels["False Positive"],
             "Needs Investigation": labels["Needs Investigation"] + conflicting}
    cards["Unclassified"] = total_alerts - sum(cards.values())

    # Chart window: the chosen days (by save time), or the 7 days ending with the latest review.
    review_days = [r.created_at.date() for r in records]
    latest = review_days[-1] if review_days else utcnow().date()
    to_day = last_day or (max(latest, first_day) if first_day else latest)
    from_day = first_day or (to_day - timedelta(days=6))
    if (to_day - from_day).days >= MAX_DAYS:
        from_day = to_day - timedelta(days=MAX_DAYS - 1)
    days = [from_day + timedelta(days=i) for i in range((to_day - from_day).days + 1)]
    window = [r for r in records if from_day <= r.created_at.date() <= to_day]

    per_day = Counter(review_days)
    per_day_class: dict[date, Counter] = defaultdict(Counter)
    for r in window:
        per_day_class[r.created_at.date()][r.classification] += 1
    reviews_per_day = [{
        "date": d.isoformat(), "count": per_day[d],
        "avg7": round(sum(per_day[d - timedelta(days=k)] for k in range(7)) / 7, 1),
    } for d in days]

    # Unclassified alerts at the end of each day (alerts imported by then, without an included decision).
    first_decision = {aid: rs[0].created_at.date() for aid, rs in by_alert.items()}
    imported_on = Counter(d.date() for (d,) in db.execute(
        select(ImportBatch.imported_at).join(Alert, Alert.import_id == ImportBatch.id)))
    decided_on = Counter(first_decision.values())
    unclassified_trend = []
    for d in days:
        imported = sum(n for day, n in imported_on.items() if day <= d)
        decided = sum(n for day, n in decided_on.items() if day <= d)
        unclassified_trend.append(max(imported - decided, 0))

    analysts = Counter(r.analyst_username for r in window)
    return {
        "source": source,
        "open_rounds": open_rounds,
        "alerts_range": {"first": iso(first_event), "last": iso(last_event)},
        "reviews_range": {"first": review_days[0].isoformat() if review_days else None,
                          "last": review_days[-1].isoformat() if review_days else None},
        "window": {"from": from_day.isoformat(), "to": to_day.isoformat()},
        "range_set": in_range is not None,
        "all_alerts": all_alerts,
        "total_alerts": total_alerts,
        "reviews_in_window": len(window),
        "cards": cards,
        "conflicting": conflicting,
        "trends": {
            **{c: [per_day_class[d][c] for d in days] for c in CLASSES},
            "Unclassified": unclassified_trend,
        },
        "reviews_per_day": reviews_per_day,
        "classifications_per_day": [{"date": d.isoformat(), **{c: per_day_class[d][c] for c in CLASSES}} for d in days],
        "reviews_per_analyst": [{"analyst": a, "count": n} for a, n in analysts.most_common()],
        "minutes_to_review": _minutes_to_review(db, window),
    }


@router.get("/me")
def my_activity(user: User = Depends(require_roles(*EVERYONE)), db: Session = Depends(get_db)) -> dict:
    """Own decisions only (wireframe 53): 5-week activity calendar, weekly confidence, classifications."""
    mine = list(db.scalars(select(Feedback).where(Feedback.analyst_id == user.id)
                           .order_by(Feedback.created_at, Feedback.id)))
    today = utcnow().date()
    first_monday = today - timedelta(days=today.weekday()) - timedelta(weeks=4)
    per_day = Counter(r.created_at.date() for r in mine)
    calendar = [{"date": (first_monday + timedelta(days=i)).isoformat(), "count": per_day[first_monday + timedelta(days=i)],
                 "future": first_monday + timedelta(days=i) > today} for i in range(35)]
    weeks = []
    for w in range(5):
        lo = first_monday + timedelta(weeks=w)
        values = [CONFIDENCE[r.confidence] for r in mine if r.confidence and lo <= r.created_at.date() < lo + timedelta(days=7)]
        weeks.append({"week": f"W{w + 1}", "start": lo.isoformat(), "average": round(sum(values) / len(values), 2) if values else None,
                      "decisions": len(values)})
    latest: dict[int, Feedback] = {}
    for r in mine:
        latest[r.alert_id] = r
    return {
        "calendar": calendar,
        "confidence_by_week": weeks,
        "classifications": {c: sum(1 for r in latest.values() if r.classification == c) for c in CLASSES},
        "decisions": len(mine),
        "revisions": sum(1 for r in mine if r.record_type == "Revision"),
        "alerts": len(latest),
        "recent": [{"id": r.id, "time": iso(r.created_at), "alert_id": r.alert_id, "alert_ref": f"#{r.alert_id}",
                    "classification": r.classification, "confidence": r.confidence, "type": r.record_type,
                    "round": r.review_round.label if r.review_round else "Live"} for r in reversed(mine[-10:])],
    }
