"""Alert Queue, Alert Details, review status and analyst feedback (A-QU, A-DT, A-RS, B-CL, B-FH, C-SM)."""
from __future__ import annotations

import json
from collections import Counter
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, Field
from sqlalchemy import and_, case, cast, func, or_, select, String
from sqlalchemy.orm import Session

from .. import outliers
from ..config import settings
from ..db import get_db, iso, utcnow
from ..deps import ANALYSTS, audit, require_roles
from ..errors import ApiError
from .. import queue_view
from ..learning import active_model, explain_model, model_status
from ..models import REVIEW_STATUSES, Alert, Feedback, PriorityRecord, ReviewRound, RoundSample, StatusChange, User, WeightVersion
from ..reviews import HOLDOUT, REASONS, RESOLVED, outcome, record_row, round_for, validate, visible_feedback
from ..scoring import explain, weights_of

SCORE_EVENTS = ("Imported", "Model activated", "Model restored", "Baseline fallback")

router = APIRouter(prefix="/api/alerts", tags=["alerts"])
def fallback_info(db: Session) -> dict:
    status = model_status(db)
    if status["active"]:
        return {"active": False, "reason": None, "message": None}
    return {"active": True, "reason": status["fallback"],
            "message": "Priority uses the base score (S_base) until a validated model is active."}


def badges(alert: Alert, model_on: bool) -> list[dict]:
    """C-AV-03 badges, each with a text label. Suppressed during baseline fallback."""
    if not model_on or alert.model_version is None:
        return []
    p = settings.params["learning"]
    out = []
    if alert.prev_s_final is not None:
        change = round(alert.s_final - alert.prev_s_final)
        if change >= p["change_points"]:
            out.append({"kind": "rose", "label": f"Rose +{change}"})
        elif change <= -p["change_points"]:
            out.append({"kind": "fell", "label": f"Fell {change}"})
    if alert.leaf_support is not None and alert.leaf_support < p["leaf_support"]:
        out.append({"kind": "low-support", "label": f"Low model support (n = {alert.leaf_support})"})
    elif alert.p_threat is not None and alert.p_threat < p["fp_badge_below"]:
        out.append({"kind": "suggests-fp", "label": f"Model suggests FP (n = {alert.leaf_support})"})
    return out
ORDERS = ("priority", "newest", "severity", "status", "time")


# ---------------------------------------------------------------- helpers

def get_alert(db: Session, alert_id: int) -> Alert:
    alert = db.get(Alert, alert_id)
    if alert is None:
        raise ApiError(404, "alert_not_found", "This alert no longer exists. Return to the queue.")
    return alert


def parse_time(value: str | None, name: str) -> datetime | None:
    if not value:
        return None
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        raise ApiError(400, "invalid_input", f"{name} must be an ISO date or time in UTC.") from None
    if parsed.tzinfo is not None:
        parsed = parsed.astimezone(UTC).replace(tzinfo=None)
    return parsed


def summary_row(alert: Alert, label: str, model_on: bool = False) -> dict:
    return {
        "id": alert.id, "ref": alert.ref, "event_time": iso(alert.event_time), "severity": alert.severity,
        "signature": alert.signature, "signature_id": alert.signature_id, "category": alert.category,
        "protocol": alert.protocol, "src_ip": alert.src_ip, "src_port": alert.src_port, "dest_ip": alert.dest_ip,
        "dest_port": alert.dest_port, "src_zone": alert.src_zone, "dest_zone": alert.dest_zone,
        "review_status": alert.review_status, "s_base": alert.s_base, "s_final": alert.s_final,
        "priority": alert.effective_priority, "overridden": alert.override_priority is not None,
        "badges": badges(alert, model_on),
        "classification": label, "batch": alert.batch_label,
    }


def round_scope(db: Session, user: User, q: str | None = None) -> dict | None:
    """B-SF-01: while a review round is open, a Security Analyst's queue lists only that round's batch (every open
    round's batch if there are several). An exact alert ID ("#400") still finds that one alert. Senior Analysts keep
    the whole queue (they oversee every batch)."""
    if user.role != "analyst" or (q and q.strip().removeprefix("#").isdigit()):
        return None
    rounds = db.execute(select(ReviewRound.label, ReviewRound.batch_label).where(ReviewRound.status == "Open")
                        .order_by(ReviewRound.label)).all()
    if not rounds:
        return None
    return {"rounds": [r for r, _ in rounds], "batches": [b for _, b in rounds]}


def double_review_ids(db: Session, alert_ids: list[int]) -> set[int]:
    """Alerts in the double-review sample of a round that is still open (B-SF-03). Shows only that a second
    reviewer decides the alert too, never what they decided."""
    if not alert_ids:
        return set()
    return set(db.scalars(select(RoundSample.alert_id).join(ReviewRound, ReviewRound.id == RoundSample.round_id)
                          .join(Alert, Alert.id == RoundSample.alert_id).where(Alert.batch_label == ReviewRound.batch_label, ReviewRound.status == "Open", RoundSample.alert_id.in_(alert_ids))))


ATTACK_TERMS = (
    ("dos", "denial of service", "denial-of-service"),
    ("ddos", "distributed denial of service", "distributed denial-of-service"),
    ("brute force", "brute-force", "bruteforce"),
    ("port scan", "portscan", "port-scan", "port scanning"),
    ("sql injection", "sqli", "sql-injection"),
    ("xss", "cross site scripting", "cross-site scripting"),
    ("malware",), ("ransomware",), ("botnet",), ("ssh",),
)


def filtered(q: str | None, severity: int | None, status: str | None, category: str | None,
             start: datetime | None, end: datetime | None):
    conditions = []
    if q and q.strip():
        typed = q.strip().lower()
        term = "%" + typed.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"  # typed % and _ are literal
        matches = [func.lower(Alert.signature).like(term, escape="\\"), func.lower(Alert.src_ip).like(term, escape="\\"),
                   func.lower(Alert.dest_ip).like(term, escape="\\"), cast(Alert.signature_id, String).like(term, escape="\\")]
        protocol = func.lower(Alert.app_proto) == typed
        matches.extend([protocol, func.lower(Alert.protocol) == typed,
                        func.lower(Alert.category).like(term, escape="\\")])
        aliases = next((group for group in ATTACK_TERMS if typed in group), None)
        if aliases:
            # Only fixed aliases enter the regex. Match complete words on SQLite and PostgreSQL.
            pattern = "(^|[^a-z0-9])(" + "|".join(aliases) + ")([^a-z0-9]|$)"
            matches = [protocol, func.lower(Alert.signature).regexp_match(pattern),
                       func.lower(Alert.category).regexp_match(pattern)]
        levels = {"high": 1, "medium": 2, "low": 3}
        states = {s.lower(): s for s in REVIEW_STATUSES}
        if typed in levels:
            matches = [Alert.severity == levels[typed]]
        elif typed in states:
            matches = [Alert.review_status == states[typed]]
        port = typed.removeprefix("port:").strip()
        if typed.startswith("port:") and port.isascii() and port.isdecimal() and len(port) <= 5 and int(port) <= 65535:
            matches = [Alert.src_port == int(port), Alert.dest_port == int(port)]
        if typed.removeprefix("#").isdigit() and len(typed) <= 18:  # "#308" or "308" also finds alert 308
            matches.append(Alert.id == int(typed.removeprefix("#")))
        conditions.append(or_(*matches))
    if severity is not None:
        conditions.append(Alert.severity == severity)
    if status:
        if status not in REVIEW_STATUSES:
            raise ApiError(400, "invalid_input", "Unknown review status.")
        conditions.append(Alert.review_status == status)
    if category:
        conditions.append(Alert.category == category)
    if start:
        conditions.append(Alert.event_time >= start)
    if end:
        conditions.append(Alert.event_time < end)
    return and_(*conditions) if conditions else None


def ordering(order: str, direction: str):
    newest = (Alert.event_time.desc(), Alert.id.desc())
    reverse = direction == "desc"
    if order == "priority":  # C-AV-01: highest first, ties newest first (baseline fallback: S_base)
        effective = func.coalesce(Alert.override_priority, Alert.s_final)  # an override is what the queue uses (C-RP-04)
        return (effective.asc() if direction == "asc" else effective.desc(), *newest)
    if order == "severity":  # severity 1 first, then newest (A-QU-02)
        return (Alert.severity.desc() if reverse else Alert.severity.asc(), *newest)
    if order == "status":  # Unreviewed, In Review, Reviewed; a second click reverses (A-QU-02)
        rank = case({"Unreviewed": 0, "In Review": 1, "Reviewed": 2}, value=Alert.review_status, else_=3)
        return (rank.desc() if reverse else rank.asc(), *newest)
    if order == "time":
        return (Alert.event_time.asc(), Alert.id.asc()) if direction == "asc" else newest
    return newest


# ---------------------------------------------------------------- queue

@router.get("")
def list_alerts(
    page: int = Query(1, ge=1), page_size: int = Query(25, ge=5, le=100),
    order: str = Query("priority"), direction: str = Query("default", alias="dir"),
    q: str | None = Query(None, max_length=200), severity: int | None = Query(None, ge=1, le=3),
    status: str | None = None, classification: str | None = None, category: str | None = None,
    start: str | None = Query(None, alias="from"), end: str | None = Query(None, alias="to"),
    assigned: str | None = None, src_zone: str | None = Query(None, max_length=64),
    user: User = Depends(require_roles(*ANALYSTS)), db: Session = Depends(get_db),
) -> dict:
    if order not in ORDERS:
        raise ApiError(400, "invalid_input", f"order must be one of {', '.join(ORDERS)}.")
    where = filtered(q, severity, status, category, parse_time(start, "from"), parse_time(end, "to"))
    stmt = select(Alert)
    if where is not None:
        stmt = stmt.where(where)
    if src_zone:  # Heatmap "Open in queue" (wireframe 47)
        stmt = stmt.where(Alert.src_zone == src_zone)
    scope = None if assigned == "me" else round_scope(db, user, q)  # assigned work may come from an earlier round
    if scope:
        stmt = stmt.where(Alert.batch_label.in_(scope["batches"]))
    if assigned is not None and assigned != "me":
        raise ApiError(400, "invalid_input", "assigned can only be 'me'.")
    if assigned == "me":  # Needs Investigation alerts assigned to this analyst and not yet resolved by them (B-FH-03)
        if user.role != "analyst":  # only Security Analysts receive assignments (A-AC-01, B-FH-03)
            audit(db, "Access denied", user=user, target="/api/alerts?assigned=me", detail="Assigned to me is for Security Analysts")
            db.commit()
            raise ApiError(403, "access_denied", "Assigned to me lists alerts assigned to a Security Analyst. Senior Analysts assign them on Needs Investigation.")
        from .review import assigned_to
        stmt = stmt.where(Alert.id.in_(assigned_to(db, user) or [0]))
    # C-AV-06: after a re-score, this user's queue keeps its order and scores until they press Refresh.
    view = queue_view.state(db, user)
    seen = queue_view.seen_at(db, user)
    if view["pending"] and order == "priority":
        stmt = queue_view.frozen_order(stmt, seen, direction, db)
    else:
        stmt = stmt.order_by(*ordering(order, direction))

    if classification:  # uses only decisions the viewer may see (A-QU-03, B04-FR09)
        valid = ("Confirmed Threat", "False Positive", "Needs Investigation", "Conflicting", "Unclassified")
        if classification not in valid:
            raise ApiError(400, "invalid_input", "Unknown classification.")
        ids = list(db.scalars(stmt.with_only_columns(Alert.id)))
        visible = visible_feedback(db, user, ids)
        ids = [i for i in ids if outcome(visible.get(i, []))["label"] == classification]
        total = len(ids)
        page_ids = ids[(page - 1) * page_size: page * page_size]
        by_id = {a.id: a for a in db.scalars(select(Alert).where(Alert.id.in_(page_ids)))} if page_ids else {}
        alerts = [by_id[i] for i in page_ids]
    else:
        total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
        alerts = list(db.scalars(stmt.offset((page - 1) * page_size).limit(page_size)))

        ids = None
    # Wireframe 10 "In this view": alerts still to review and high-severity alerts, across all pages.
    if ids is None:
        severities = db.execute(select(Alert.severity, Alert.review_status).where(
            Alert.id.in_(stmt.with_only_columns(Alert.id).order_by(None)))).all()
    else:
        severities = []
        for start_at in range(0, len(ids), 500):
            severities += db.execute(select(Alert.severity, Alert.review_status).where(Alert.id.in_(ids[start_at:start_at + 500]))).all()
    to_review = sum(1 for _, s in severities if s != "Reviewed")
    high = sum(1 for sev, _ in severities if sev == 1)

    visible = visible_feedback(db, user, [a.id for a in alerts])
    trend = signature_trend(db, alerts)
    fallback = fallback_info(db)
    model_on = not fallback["active"]
    doubles = double_review_ids(db, [a.id for a in alerts])
    items = [{**summary_row(a, outcome(visible.get(a.id, []))["label"], model_on), "signature_last_hour": trend[a.id],
              "double_review": a.id in doubles} for a in alerts]
    if view["pending"]:  # show the scores and Rose / Fell badges the queue had at the user's scoring time
        frozen = queue_view.frozen_rows(db, seen, [a.id for a in alerts])
        for item, alert in zip(items, alerts):
            if alert.id in frozen:
                score, before, version = frozen[alert.id]
                item["s_final"] = score
                item["priority"] = alert.override_priority if alert.override_priority is not None else score
                item["badges"] = queue_view.frozen_badges(score, before, version) if model_on or version else []
    return {"items": items, "page": page, "page_size": page_size, "total": total, "to_review": to_review,
            "high_severity": high, "total_pages": max(1, -(-total // page_size)), "order": order,
            "fallback": fallback, "model": model_status(db), "update": view, "round_scope": scope}


@router.get("/queue-state")
def queue_state(user: User = Depends(require_roles(*ANALYSTS)), db: Session = Depends(get_db)) -> dict:
    """Polled by the queue: is a newer scoring waiting for this user's Refresh? (C-AV-06)"""
    return queue_view.state(db, user)


@router.get("/what-changed")
def what_changed(user: User = Depends(require_roles(*ANALYSTS)), db: Session = Depends(get_db)) -> dict:
    """Alerts that moved by 5 points or more since this user's scoring, newest first (C-AV-06, wireframe 13)."""
    return queue_view.what_changed(db, user)


@router.post("/refresh")
def refresh_queue(user: User = Depends(require_roles(*ANALYSTS)), db: Session = Depends(get_db)) -> dict:
    """Apply the latest scoring to this user's queue (wireframe 14: "Order updated to model vN")."""
    return queue_view.refresh(db, user)


def signature_trend(db: Session, alerts: list[Alert]) -> dict[int, list[int]]:
    """Wireframe 10 sparkline: alerts with the same signature in the hour up to each alert, in six 10-minute bins."""
    out: dict[int, list[int]] = {}
    by_sid: dict[int, list[Alert]] = {}
    for a in alerts:
        by_sid.setdefault(a.signature_id, []).append(a)
    for sid, group in by_sid.items():
        lo = min(a.event_time for a in group) - timedelta(hours=1)
        hi = max(a.event_time for a in group)
        times = list(db.scalars(select(Alert.event_time).where(Alert.signature_id == sid, Alert.event_time >= lo, Alert.event_time <= hi)))
        for a in group:
            bins = [0] * 6
            for t in times:
                age = (a.event_time - t).total_seconds()
                if 0 <= age < 3600:
                    bins[5 - int(age // 600)] += 1
            out[a.id] = bins
    return out


@router.get("/facets")
def facets(_user: User = Depends(require_roles(*ANALYSTS)), db: Session = Depends(get_db)) -> dict:
    categories = [c for (c,) in db.execute(select(Alert.category).distinct().order_by(Alert.category))]
    first, last = db.execute(select(func.min(Alert.event_time), func.max(Alert.event_time))).one()
    return {"categories": categories, "first_event": iso(first), "last_event": iso(last),
            "classifications": ["Confirmed Threat", "False Positive", "Needs Investigation", "Conflicting", "Unclassified"],
            "reasons": REASONS}


@router.get("/histogram")
def histogram(
    day: str | None = None, q: str | None = Query(None, max_length=200), severity: int | None = Query(None, ge=1, le=3),
    status: str | None = None, category: str | None = None, src_zone: str | None = Query(None, max_length=64),
    user: User = Depends(require_roles(*ANALYSTS)), db: Session = Depends(get_db),
) -> dict:
    """Alerts per hour for one UTC day (wireframes 10-11), with the same filters and round scope (B-SF-01) as the
    queue, so the chart matches the rows below it. Opens on the newest day with a matching alert; the day arrows
    step through days with matches (every day if nothing matches)."""
    where = filtered(q, severity, status, category, None, None)
    stmt = select(Alert.event_time)
    if where is not None:
        stmt = stmt.where(where)
    if src_zone:
        stmt = stmt.where(Alert.src_zone == src_zone)
    scope = round_scope(db, user, q)
    all_times = select(Alert.event_time)
    if scope:
        stmt = stmt.where(Alert.batch_label.in_(scope["batches"]))
        all_times = all_times.where(Alert.batch_label.in_(scope["batches"]))
    days = sorted({t.date().isoformat() for t in db.scalars(stmt)}) or sorted({t.date().isoformat() for t in db.scalars(all_times)})
    if not days:
        return {"day": None, "days": [], "counts": [0] * 24}
    chosen = day if day in days else days[-1]
    start = datetime.fromisoformat(chosen)
    counts = [0] * 24
    bins = {}
    for t in db.scalars(stmt.where(Alert.event_time >= start, Alert.event_time < start + timedelta(days=1))):
        counts[t.hour] += 1
        second = t.hour * 3600 + t.minute * 60 + t.second // 10 * 10
        bins[second] = bins.get(second, 0) + 1
    result = {"day": chosen, "days": days, "counts": counts}
    if bins and 0 < max(bins) - min(bins) < 3600:
        result["detail"] = {"start": min(bins), "counts": [
            bins.get(s, 0) for s in range(min(bins), max(bins) + 1, 10)
        ]}
    return result


# ---------------------------------------------------------------- details

@router.get("/{alert_id}")
def alert_details(alert_id: int, user: User = Depends(require_roles(*ANALYSTS)), db: Session = Depends(get_db)) -> dict:
    alert = get_alert(db, alert_id)
    review_round = round_for(db, alert)
    state = outcome(visible_feedback(db, user, [alert.id]).get(alert.id, []))
    batch = alert.import_batch
    fallback = fallback_info(db)
    model_on = not fallback["active"]
    # Why this priority? (wireframe 26): the model of the score before the latest re-score, and when the weights were saved.
    scored = list(db.scalars(select(PriorityRecord).where(PriorityRecord.alert_id == alert.id, PriorityRecord.event.in_(SCORE_EVENTS))
                             .order_by(PriorityRecord.time.desc(), PriorityRecord.id.desc()).limit(2)))
    weights_row = db.scalar(select(WeightVersion).where(WeightVersion.version == alert.weights_version))
    return {
        **summary_row(alert, state["label"], model_on),
        "flow_id": alert.flow_id, "app_proto": alert.app_proto, "conflicting": state["conflicting"],
        "round": {"label": review_round.label, "status": review_round.status} if review_round else None,
        "holdout": alert.batch_label == HOLDOUT(),
        "provenance": {"import_id": batch.id, "file_name": batch.file_name, "sha256": batch.sha256,
                       "imported_at": iso(batch.imported_at), "source": batch.source,
                       "security_onion_version": batch.security_onion_version, "suricata_version": batch.suricata_version,
                       "ruleset": batch.ruleset, "replay_procedure": batch.replay_procedure,
                       "zone_map_version": batch.zone_map_version, "weights_version": batch.weights_version},
        "double_review": bool(review_round and db.scalar(select(RoundSample.id).where(
            RoundSample.round_id == review_round.id, RoundSample.alert_id == alert.id))),
        "score": {"s_base": alert.s_base, "s_final": alert.s_final, "s_final_raw": alert.s_final_raw, "effective": alert.effective_priority,
                  "a_learned": alert.a_learned, "a_raw": alert.a_raw, "p_threat": alert.p_threat, "leaf_support": alert.leaf_support,
                  "model_version": alert.model_version, "fallback": fallback,
                  "override": {"value": alert.override_priority, "reason": alert.override_reason, "by": alert.override_by,
                               "at": iso(alert.override_at)} if alert.override_priority is not None else None,
                  "factors": explain(alert, weights_of(db, alert.weights_version)), "badges": badges(alert, model_on),
                  "severity_1_protection": alert.severity == 1 and (alert.a_raw or 0) < 0,
                  "low_support": alert.leaf_support is not None and alert.leaf_support < settings.params["learning"]["leaf_support"],
                  "clipped": alert.s_final_raw is not None and alert.s_final_raw != alert.s_final,
                  "model": explain_model(alert, active_model(db)),
                  "previous": alert.prev_s_final,
                  "previous_model": (scored[1].model_version or "baseline") if len(scored) > 1 else None,
                  "weights_saved_at": iso(weights_row.created_at) if weights_row else None,
                  "a_max": float(settings.params["learning"]["adjustment_c"]),
                  "min_support": int(settings.params["learning"]["leaf_support"])},
    }


@router.get("/{alert_id}/raw")
def raw_event(alert_id: int, _user: User = Depends(require_roles(*ANALYSTS)), db: Session = Depends(get_db)) -> dict:
    alert = get_alert(db, alert_id)
    return {"raw": alert.raw_eve, "parsed": json.loads(alert.raw_eve)}


@router.get("/{alert_id}/status-history")
def status_history(alert_id: int, user: User = Depends(require_roles(*ANALYSTS)), db: Session = Depends(get_db)) -> dict:
    """Review-status timeline, oldest first (wireframe 20). A change saved together with a decision is named after
    it, e.g. "Review saved (Confirmed Threat)", but only when the viewer may see that decision (blind rounds).
    A saved decision that left the status as it was (e.g. a second reviewer on an alert that is already Reviewed)
    gets its own row marked "status unchanged", under the same rule: own saves always, others' only once visible."""
    get_alert(db, alert_id)
    rows = list(db.scalars(select(StatusChange).where(StatusChange.alert_id == alert_id)
                           .order_by(StatusChange.time, StatusChange.id)))
    decisions = visible_feedback(db, user, [alert_id]).get(alert_id, [])
    roles = dict(db.execute(select(User.username, User.role).where(User.username.in_({r.username for r in rows}))).all())
    # A decision belongs to the status change saved with it: same person, closest in time, within 5 seconds.
    saved_with: dict[int, Feedback] = {}
    for f in decisions:
        near = [(abs((f.created_at - r.time).total_seconds()), r.id) for r in rows
                if r.previous is not None and r.username == f.analyst_username and r.id not in saved_with]
        near = [n for n in near if n[0] <= 5]
        if near:
            saved_with[min(near)[1]] = f
    named = {f.id for f in saved_with.values()}
    items = []
    for r in rows:
        saved = saved_with.get(r.id)
        label = None
        if saved is not None:
            label = f"{'Adjudication' if saved.record_type == 'Adjudication' else 'Review'} saved ({saved.classification})"
        if r.previous is None:
            event = "Imported"
        elif r.previous == "Reviewed":
            event = "Reopened by Senior Analyst" if roles.get(r.username) == "lead" else "Reopened"
            if label:
                event = f"{event} · {label}"
        elif label:
            event = label
        elif r.new == "In Review":
            event = "Opened for review"
        elif r.new == "Reviewed":
            event = "Marked Reviewed"
        else:
            event = f"Set to {r.new}"
        items.append({"id": r.id, "previous": r.previous, "new": r.new, "user": r.username, "time": iso(r.time),
                      "event": event, "_at": r.time})
    for f in decisions:
        if f.id in named:
            continue
        status = next((r.new for r in reversed(rows) if r.time <= f.created_at), "Unreviewed")
        kind = "Adjudication" if f.record_type == "Adjudication" else "Review"
        items.append({"id": f"d{f.id}", "previous": status, "new": status, "user": f.analyst_username,
                      "time": iso(f.created_at), "event": f"{kind} saved ({f.classification}) · status unchanged",
                      "unchanged": True, "_at": f.created_at})
    items.sort(key=lambda item: item.pop("_at"))
    return {"items": items}


@router.get("/{alert_id}/source-activity")
def source_activity(alert_id: int, _user: User = Depends(require_roles(*ANALYSTS)), db: Session = Depends(get_db)) -> dict:
    """Alerts per hour from this alert's source address on its UTC day (wireframe 17), with the burst line
    median + 3×MAD over the 24 hours (MAD taken as at least 1)."""
    alert = get_alert(db, alert_id)
    day = alert.event_time.replace(hour=0, minute=0, second=0, microsecond=0)
    times = db.scalars(select(Alert.event_time).where(Alert.src_ip == alert.src_ip, Alert.event_time >= day,
                                                      Alert.event_time < day + timedelta(days=1)))
    hours = [0] * 24
    for t in times:
        hours[t.hour] += 1
    stats = outliers.threshold(hours)  # P-29
    median, mad, threshold = stats["median"], stats["mad"], stats["threshold"]
    bursts = [h for h, v in enumerate(hours) if v > threshold]
    return {"src_ip": alert.src_ip, "day": day.date().isoformat(), "hour_of_alert": alert.event_time.hour,
            "hours": [{"hour": h, "count": v, "burst": h in bursts} for h, v in enumerate(hours)],
            "median": median, "mad": mad, "threshold": threshold, "total": sum(hours),
            "peak": max(range(24), key=lambda h: hours[h])}


@router.get("/{alert_id}/priority-history")
def priority_history(alert_id: int, _user: User = Depends(require_roles(*ANALYSTS)), db: Session = Depends(get_db)) -> dict:
    get_alert(db, alert_id)
    rows = db.scalars(select(PriorityRecord).where(PriorityRecord.alert_id == alert_id)
                      .order_by(PriorityRecord.time.desc(), PriorityRecord.id.desc()))
    return {"items": [{"id": r.id, "time": iso(r.time), "event": r.event, "s_base": r.s_base, "a_learned": r.a_learned,
                       "s_final": r.s_final, "model_version": r.model_version, "weights_version": r.weights_version,
                       "override": r.override, "reason": r.reason, "user": r.username} for r in rows]}


# ---------------------------------------------------------------- status

class StatusIn(BaseModel):
    status: str


def change_status(db: Session, alert: Alert, user: User, new: str, note: str | None = None, round_id: int | None = None) -> bool:
    if new not in REVIEW_STATUSES:
        raise ApiError(400, "invalid_status", "Status must be Unreviewed, In Review or Reviewed.")
    if new == alert.review_status:
        return False
    if alert.review_status == "Reviewed" and user.role != "lead":
        raise ApiError(403, "reopen_not_allowed", "Only a Senior Analyst / SOC Lead can reopen a reviewed alert.")
    if new == "Reviewed":
        has_decision = db.scalar(select(func.count()).select_from(Feedback).where(
            Feedback.alert_id == alert.id, Feedback.analyst_id == user.id))
        if not has_decision:
            raise ApiError(400, "classification_required", "Save a classification before marking this alert Reviewed.")
    db.add(StatusChange(alert_id=alert.id, previous=alert.review_status, new=new, user_id=user.id, username=user.username))
    if note is None:  # the step in words, as in the Status History and the Audit Log (wireframes 20, 37)
        note = ("Opened for review" if alert.review_status == "Unreviewed" and new == "In Review"
                else "Reopened by Senior Analyst / SOC Lead" if alert.review_status == "Reviewed"
                else "Marked Reviewed" if new == "Reviewed" else f"Set to {new}")
    audit(db, "Status change", user=user, target=alert.ref, before=alert.review_status, after=new, detail=note,
          round_id=round_id)
    alert.review_status = new
    return True


@router.post("/{alert_id}/status")
def set_status(alert_id: int, body: StatusIn, user: User = Depends(require_roles(*ANALYSTS)), db: Session = Depends(get_db)) -> dict:
    alert = get_alert(db, alert_id)
    change_status(db, alert, user, body.status)
    db.commit()
    return {"review_status": alert.review_status}


# ---------------------------------------------------------------- feedback

class FeedbackIn(BaseModel):
    classification: str
    reason_code: str
    notes: str = Field(default="", max_length=4000)
    confidence: str | None = None
    status: str | None = None          # optional status change saved in the same transaction
    adjudicate: bool = False           # Senior Analyst / SOC Lead deciding a Conflicting alert
    # The id of the reviewer's own latest record when the form was opened (null if none). When sent, a save
    # is refused if another tab or session saved a newer record in between, instead of silently revising it.
    previous_id: int | None = None


def own_latest(db: Session, alert_id: int, user_id: int) -> Feedback | None:
    """The reviewer's own latest decision on an alert (adjudications are separate)."""
    return db.scalar(select(Feedback).where(Feedback.alert_id == alert_id, Feedback.analyst_id == user_id,
                                            Feedback.record_type != "Adjudication")
                     .order_by(Feedback.created_at.desc(), Feedback.id.desc()).limit(1))


@router.get("/{alert_id}/feedback")
def alert_feedback(alert_id: int, user: User = Depends(require_roles(*ANALYSTS)), db: Session = Depends(get_db)) -> dict:
    alert = get_alert(db, alert_id)
    records = visible_feedback(db, user, [alert.id]).get(alert.id, [])
    state = outcome(records)
    review_round = round_for(db, alert)
    mine = own_latest(db, alert.id, user.id)
    blind = None
    if review_round and review_round.status == "Open":
        blind = {"round": review_round.label,
                 "message": "Other reviewers' decisions and conflict flags for this alert stay hidden until the round closes."}
    return {"items": [record_row(r) for r in reversed(records)], "classification": state["label"],
            "conflicting": state["conflicting"], "my_latest": record_row(mine) if mine else None,
            "blind": blind, "can_adjudicate": user.role == "lead" and state["conflicting"],
            "round_closed": bool(review_round and review_round.status == "Closed"), "holdout": alert.batch_label == HOLDOUT()}


@router.post("/{alert_id}/feedback", status_code=201)
def save_feedback(alert_id: int, body: FeedbackIn, user: User = Depends(require_roles(*ANALYSTS)),
                  db: Session = Depends(get_db)) -> dict:
    alert = get_alert(db, alert_id)
    if alert.batch_label == HOLDOUT():
        raise ApiError(409, "holdout_batch", f"{HOLDOUT()} alerts are reserved for the final evaluation and cannot be reviewed.")
    problem = validate(body.classification, body.reason_code, body.notes, body.confidence)
    if problem:
        raise ApiError(400, "invalid_review", problem)

    review_round = round_for(db, alert)
    if body.adjudicate:
        if user.role != "lead":
            raise ApiError(403, "access_denied", "Only a Senior Analyst / SOC Lead can adjudicate.")
        if not outcome(visible_feedback(db, user, [alert.id]).get(alert.id, []))["conflicting"]:
            raise ApiError(409, "not_conflicting", "This alert is not Conflicting, so there is nothing to adjudicate.")
        if body.classification not in RESOLVED:
            raise ApiError(400, "invalid_review", "An adjudication must be Confirmed Threat or False Positive.")
        if not body.notes.strip():
            raise ApiError(400, "invalid_review", "Add a note explaining the deciding classification.")
        record_type, revision_of, round_id, simulated = "Adjudication", None, None, False
    else:
        if review_round and review_round.status == "Closed":
            # A late decision is refused and recorded (wireframe 36: "late decisions refused and recorded").
            audit(db, "Late decision refused", user=user, target=alert.ref, round_id=review_round.id,
                  detail=f"Round {review_round.label} closed {iso(review_round.closed_at)}")
            db.commit()
            raise ApiError(409, "round_closed", f"Round {review_round.label} is closed. Decisions can no longer be added to it.")
        round_id = review_round.id if review_round else None
        simulated = review_round is not None  # decisions in a numbered round are simulated feedback (B-SF-01)
        own = own_latest(db, alert.id, user.id)
        others = db.scalar(select(func.count()).select_from(Feedback).where(
            Feedback.alert_id == alert.id, Feedback.analyst_id != user.id))
        if "previous_id" in body.model_fields_set and body.previous_id != (own.id if own else None):
            raise ApiError(409, "review_changed", "Your review of this alert changed in another tab or session. "
                           "Reload the alert before saving.")
        same = own is not None and (own.classification, own.reason_code, own.notes, own.confidence) == (
            body.classification, body.reason_code, body.notes, body.confidence)
        if same and not body.status:  # a repeated click on Save does not create a duplicate record
            return {"record": record_row(own), "review_status": alert.review_status, "unchanged": True}
        if own is not None:
            record_type, revision_of = "Revision", own.id
        else:
            record_type, revision_of = ("Independent review" if others else "Original"), None

    record = Feedback(alert_id=alert.id, analyst_id=user.id, analyst_username=user.username,
                      classification=body.classification, reason_code=body.reason_code, notes=body.notes,
                      confidence=body.confidence, record_type=record_type, revision_of=revision_of,
                      round_id=round_id, simulated=simulated, created_at=utcnow())
    db.add(record)
    db.flush()
    audit(db, "Adjudication" if body.adjudicate else "Review saved", user=user, target=alert.ref,
          detail=f"{record_type} · {body.classification} · {body.reason_code}", round_id=round_id)
    if body.status:
        saved = "Adjudication saved" if body.adjudicate else "Review saved"
        change_status(db, alert, user, body.status, note=f"{saved} ({body.classification})", round_id=round_id)
    if not body.adjudicate:
        from ..flags import scan
        for flag in scan(db, reviewer_id=user.id):  # suspicious patterns are flagged as they appear (NFR-SEC-13)
            audit(db, "Feedback flagged", username="system", target=flag.code, detail=f"{flag.reviewer} · {flag.pattern}")
    db.commit()  # one transaction: the record, its audit entry and any status change (NFR-INT-02)
    db.refresh(record)
    return {"record": record_row(record), "review_status": alert.review_status}


# ---------------------------------------------------------------- similar alerts

@router.get("/{alert_id}/similar")
def similar(alert_id: int, user: User = Depends(require_roles(*ANALYSTS)), db: Session = Depends(get_db)) -> dict:
    """C-SM-01/02: same signature ID, source zone and protocol in the previous 7 days of event time."""
    alert = get_alert(db, alert_id)
    p = settings.params["similar_alerts"]
    since = alert.event_time - timedelta(days=p["window_days"])
    match = and_(Alert.signature_id == alert.signature_id, Alert.src_zone == alert.src_zone,
                 Alert.protocol == alert.protocol, Alert.event_time >= since, Alert.event_time < alert.event_time,
                 Alert.id != alert.id)
    matches = list(db.scalars(select(Alert).where(match).order_by(Alert.event_time.desc(), Alert.id.desc())))
    visible = visible_feedback(db, user, [a.id for a in matches])
    counts, reasons, by_label = Counter(), Counter(), {}
    for a in matches:
        state = outcome(visible.get(a.id, []))
        counts[state["label"]] += 1
        by_label.setdefault(state["label"], []).append(a.id)
        if state["label"] in RESOLVED and state["record"] is not None:
            reasons[state["record"].reason_code] += 1
    resolved = counts["Confirmed Threat"] + counts["False Positive"]
    less_common = None
    if counts["Confirmed Threat"] != counts["False Positive"] and min(counts["Confirmed Threat"], counts["False Positive"]) > 0:
        less_common = "Confirmed Threat" if counts["Confirmed Threat"] < counts["False Positive"] else "False Positive"
    return {
        "criteria": {"signature_id": alert.signature_id, "src_zone": alert.src_zone, "protocol": alert.protocol,
                     "window_days": p["window_days"], "fixed": True},
        "total": len(matches),
        "items": [summary_row(a, outcome(visible.get(a.id, []))["label"]) for a in matches[:p["max_listed"]]],
        "counts": {"Confirmed Threat": counts["Confirmed Threat"], "False Positive": counts["False Positive"],
                   "Needs Investigation": counts["Needs Investigation"], "Conflicting": counts["Conflicting"],
                   "Unclassified": counts["Unclassified"]},
        "resolved": resolved, "min_resolved": p["min_resolved"], "enough_history": resolved >= p["min_resolved"],
        "common_reason": reasons.most_common(1)[0][0] if reasons and resolved >= p["min_resolved"] else None,
        "less_common": {"classification": less_common, "alert_ids": by_label.get(less_common, [])} if less_common else None,
    }
