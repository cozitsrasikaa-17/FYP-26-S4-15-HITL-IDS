"""Overview counts (A-DB-01, A-DB-02). Same shape as frontend/src/overview-proposed.json."""
from __future__ import annotations

from collections import Counter
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db, iso, utcnow
from ..deps import EVERYONE, require_roles
from ..models import Alert, Feedback, ImportBatch, User

router = APIRouter(prefix="/api/overview", tags=["overview"])


@router.get("")
def overview(range_: str = Query("all", alias="range", pattern="^(all|week|latest)$"),
             _user: User = Depends(require_roles(*EVERYONE)), db: Session = Depends(get_db)) -> dict:
    scope = []
    if range_ == "week":  # alerts from imports made in the last 7 days
        recent = select(ImportBatch.id).where(ImportBatch.imported_at >= utcnow() - timedelta(days=7))
        scope.append(Alert.import_id.in_(recent))
    elif range_ == "latest":
        latest = db.scalar(select(func.max(ImportBatch.id)).where(ImportBatch.imported > 0))
        scope.append(Alert.import_id == (latest or -1))

    def counts(column):
        return dict(db.execute(select(column, func.count()).where(*scope).group_by(column)).all())

    status = counts(Alert.review_status)
    severity = counts(Alert.severity)
    categories = sorted(counts(Alert.category).items(), key=lambda kv: (-kv[1], kv[0]))
    if len(categories) > 10:  # top 10 plus Other (A-DB-02)
        categories = categories[:10] + [("Other", sum(c for _, c in categories[10:]))]

    today = utcnow().date()
    first_day = today - timedelta(days=6)
    per_day = dict(db.execute(select(func.date(Feedback.created_at), func.count())
                              .where(Feedback.created_at >= first_day).group_by(func.date(Feedback.created_at))).all())
    per_day = {str(k): v for k, v in per_day.items()}
    latest_high = db.scalars(select(Alert).where(*scope, Alert.severity == 1, Alert.review_status == "Unreviewed")
                             .order_by(Alert.event_time.desc(), Alert.id.desc()).limit(5))
    # Wireframe 05 extras: trend across imports, hourly volume per capture day, top signatures.
    imports = list(db.execute(select(ImportBatch.id).where(ImportBatch.imported > 0).order_by(ImportBatch.id)).scalars())
    rows = db.execute(select(Alert.import_id, Alert.review_status)).all()
    trends = {"total": [], "unreviewed": [], "in-review": [], "reviewed": []}
    for import_id in imports:
        upto = [status for imp, status in rows if imp <= import_id]
        trends["total"].append(len(upto))
        trends["unreviewed"].append(upto.count("Unreviewed"))
        trends["in-review"].append(upto.count("In Review"))
        trends["reviewed"].append(upto.count("Reviewed"))

    hours = Counter()
    detail = Counter()
    for t in db.scalars(select(Alert.event_time).where(*scope)):
        hours[t.replace(minute=0, second=0, microsecond=0)] += 1
        if len(detail) <= 7 * 180:
            detail[t.replace(second=t.second // 10 * 10, microsecond=0)] += 1
    days = sorted({h.date() for h in hours})
    epoch = datetime(1970, 1, 1)
    ms = lambda t: int((t - epoch).total_seconds() * 1000)  # noqa: E731
    # Keep short captures separate. Fall back to hourly for the entire selection
    # if any day is too long, so the graph never omits selected alerts.
    capture_windows = []
    if 1 <= len(days) <= 7 and len(detail) <= 7 * 180:
        for day in days:
            times = [t for t in detail if t.date() == day]
            cursor, end = min(times), max(times)
            if end - cursor >= timedelta(minutes=30) or cursor == end:
                capture_windows.clear()
                break
            window = []
            while cursor <= end:
                window.append({"time": ms(cursor), "count": detail[cursor]})
                cursor += timedelta(seconds=10)
            capture_windows.append(window)
    short_volume = capture_windows[0] if len(capture_windows) == 1 else []
    volume = []
    for index, day in enumerate(days):
        if index and (day - days[index - 1]).days > 1:  # a gap: days that were not replayed
            volume.append({"time": ms(datetime.combine(days[index - 1] + timedelta(days=1), datetime.min.time())), "count": None})
        start = datetime.combine(day, datetime.min.time())
        volume.extend({"time": ms(start + timedelta(hours=h)), "count": hours.get(start + timedelta(hours=h), 0)} for h in range(24))
    top = db.execute(select(Alert.signature_id, Alert.signature, func.count()).where(*scope)
                     .group_by(Alert.signature_id, Alert.signature).order_by(func.count().desc(), Alert.signature_id).limit(5)).all()

    return {
        "range": range_,
        "trends": trends,
        "alert_volume": volume,
        "short_volume": short_volume,
        "capture_windows": capture_windows if len(capture_windows) > 1 else [],
        "volume_ticks": [ms(datetime.combine(d, datetime.min.time())) for d in days],
        "top_signatures": [{"id": str(sid), "signature_id": sid, "label": sig, "count": n} for sid, sig, n in top],
        "total_alerts": sum(status.values()),
        "review_status_counts": {"unreviewed": status.get("Unreviewed", 0), "in_review": status.get("In Review", 0),
                                 "reviewed": status.get("Reviewed", 0)},
        "severity_counts": {str(level): severity.get(level, 0) for level in (1, 2, 3)},
        "category_counts": [{"category": c, "count": n} for c, n in categories],
        "reviews_per_day": [{"date": (first_day + timedelta(days=i)).isoformat(),
                             "count": per_day.get((first_day + timedelta(days=i)).isoformat(), 0)} for i in range(7)],
        "latest_unreviewed_severity_1_alerts": [
            {"id": a.ref, "alert_id": a.id, "event_timestamp": iso(a.event_time), "signature": a.signature,
             "src_ip": a.src_ip, "dest_ip": a.dest_ip} for a in latest_high],
    }
