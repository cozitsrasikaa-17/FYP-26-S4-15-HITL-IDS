"""Review Round Quality Report (B-SF-03, PUM 4.9.5), review coverage (from the live-alerts branch), the
Conflicts list (B-FH-02) and Status History. Decisions in an open round are never shown or counted here:
the round is blind until it closes (B-SF-03)."""
from __future__ import annotations

from collections import Counter, defaultdict
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db, iso, utcnow
from ..deps import ANALYSTS, LEAD, require_roles
from ..errors import ApiError
from ..models import Alert, Feedback, ReviewRound, RoundSample, StatusChange, User
from ..reviews import CLASSIFICATIONS, RESOLVED, outcome

router = APIRouter(prefix="/api", tags=["reports"])
REPORTERS = ("lead", "admin")
SHORT = {"Confirmed Threat": "CT", "False Positive": "FP", "Needs Investigation": "NI"}


def closed_round_records(db: Session, alert_ids: list[int] | None = None) -> dict[int, list[Feedback]]:
    """Every record outside open rounds, oldest first, grouped by alert."""
    stmt = (select(Feedback).outerjoin(ReviewRound, Feedback.round_id == ReviewRound.id)
            .where((Feedback.round_id.is_(None)) | (ReviewRound.status == "Closed"))
            .order_by(Feedback.created_at, Feedback.id))
    out: dict[int, list[Feedback]] = defaultdict(list)
    if alert_ids is not None:
        for start in range(0, len(alert_ids), 500):
            for row in db.scalars(stmt.where(Feedback.alert_id.in_(alert_ids[start:start + 500]))):
                out[row.alert_id].append(row)
        return out
    for row in db.scalars(stmt):
        out[row.alert_id].append(row)
    return out


def fleiss_kappa(matrix: list[list[int]]) -> float | None:
    """Fleiss' kappa for two raters over the three classes, from the Reviewer 1 × Reviewer 2 matrix."""
    pairs = sum(map(sum, matrix))
    if not pairs:
        return None
    observed = sum(matrix[i][i] for i in range(3)) / pairs
    share = [(sum(matrix[i]) + sum(row[i] for row in matrix)) / (2 * pairs) for i in range(3)]
    expected = sum(p * p for p in share)
    return None if expected >= 1 else round((observed - expected) / (1 - expected), 3)


def round_pairs(db: Session, review_round: ReviewRound) -> list[tuple[Feedback, Feedback]]:
    """For each double-review sample alert, the latest decision of its first two reviewers in the round."""
    sample = set(db.scalars(select(RoundSample.alert_id).join(Alert, Alert.id == RoundSample.alert_id).where(Alert.batch_label == review_round.batch_label, RoundSample.round_id == review_round.id)))
    latest: dict[int, dict[int, Feedback]] = defaultdict(dict)
    first_seen: dict[int, dict[int, tuple]] = defaultdict(dict)
    for record in db.scalars(select(Feedback).where(Feedback.round_id == review_round.id,
                                                    Feedback.record_type != "Adjudication")
                             .order_by(Feedback.created_at, Feedback.id)):
        if record.alert_id in sample:
            latest[record.alert_id][record.analyst_id] = record
            first_seen[record.alert_id].setdefault(record.analyst_id, (record.created_at, record.id))
    pairs = []
    for alert_id, by_analyst in latest.items():
        if len(by_analyst) >= 2:
            first, second = sorted(by_analyst, key=lambda a: first_seen[alert_id][a])[:2]
            pairs.append((by_analyst[first], by_analyst[second]))
    return pairs


def agreement_of(pairs: list[tuple[Feedback, Feedback]]) -> tuple[list[list[int]], int]:
    index = {c: i for i, c in enumerate(CLASSIFICATIONS)}
    matrix = [[0, 0, 0] for _ in range(3)]
    for a, b in pairs:
        matrix[index[a.classification]][index[b.classification]] += 1
    return matrix, sum(matrix[i][i] for i in range(3))


@router.get("/reports/round-quality")
def round_quality(label: str | None = Query(None, alias="round"), _user: User = Depends(require_roles(*REPORTERS)),
                  db: Session = Depends(get_db)) -> dict:
    rounds = list(db.scalars(select(ReviewRound).order_by(ReviewRound.id)))
    counts = dict(db.execute(select(Alert.batch_label, func.count()).group_by(Alert.batch_label)).all())
    listing = [{"label": r.label, "batch": r.batch_label, "status": r.status, "alerts": counts.get(r.batch_label, 0),
                "closed_at": iso(r.closed_at)} for r in rounds]
    by_round = []
    for r in rounds:
        if r.status == "Closed":
            matrix, agreed = agreement_of(round_pairs(db, r))
            total = sum(map(sum, matrix))
            if total:
                by_round.append({"round": r.label, "agreement": round(agreed / total * 100, 1), "pairs": total})
    result = {"rounds": listing, "agreement_by_round": by_round, "report": None}
    chosen = next((r for r in rounds if r.label == label), None) if label else next(
        (r for r in reversed(rounds) if r.status == "Closed"), None)
    if label and chosen is None:
        raise ApiError(404, "not_found", f"There is no round {label}.")
    if chosen is None:
        return result
    result["selected"] = chosen.label
    if chosen.status != "Closed":
        result["reason"] = f"Round {chosen.label} is open. Its report is available after it closes (blind round)."
        return result

    alert_ids = list(db.scalars(select(Alert.id).where(Alert.batch_label == chosen.batch_label)))
    records = closed_round_records(db, alert_ids)
    labels = Counter()
    conflicts, adjudicated = [], 0
    signatures = dict(db.execute(select(Alert.id, Alert.signature).where(Alert.id.in_(list(records) or [0]))).all())
    for alert_id, items in records.items():
        state = outcome(items)
        labels[state["label"]] += 1
        if any(r.record_type == "Adjudication" for r in items):
            adjudicated += 1
        was_adjudicated = any(r.record_type == "Adjudication" for r in items)
        if state["conflicting"] or was_adjudicated:  # wireframe 48 lists adjudicated conflicts too
            latest = {}
            for r in items:
                if r.record_type != "Adjudication":
                    latest[r.analyst_id] = r
            conflicts.append({"alert_id": alert_id, "signature": signatures.get(alert_id),
                              "reviews": [{"analyst": r.analyst_username, "classification": r.classification,
                                           "reason_code": r.reason_code} for r in latest.values()],
                              "status": "Needs adjudication" if state["conflicting"] else "Adjudicated",
                              "detected": iso(max(r.created_at for r in latest.values()))})
    pairs = round_pairs(db, chosen)
    matrix, agreed = agreement_of(pairs)
    total = sum(map(sum, matrix))
    sample_size = db.scalar(select(func.count()).select_from(RoundSample).join(Alert, Alert.id == RoundSample.alert_id).where(Alert.batch_label == chosen.batch_label, RoundSample.round_id == chosen.id))
    reviewed = sum(labels.values())
    calibration = chosen.batch_label == "B0"
    result["report"] = {
        "round": chosen.label, "batch": chosen.batch_label, "alerts": len(alert_ids), "sample_size": sample_size,
        "pairs": total, "agreements": agreed, "agreement": round(agreed / total * 100, 1) if total else None,
        "fleiss_kappa": fleiss_kappa(matrix), "matrix": matrix, "classes": list(CLASSIFICATIONS),
        "class_balance": {label: labels.get(label, 0) for label in (*CLASSIFICATIONS, "Conflicting")},
        "not_reviewed": len(alert_ids) - reviewed, "needs_investigation": labels.get("Needs Investigation", 0),
        "conflicts": sorted(conflicts, key=lambda c: c["alert_id"]), "adjudicated": adjudicated,
        "eligible": 0 if calibration else sum(labels.get(c, 0) for c in RESOLVED), "calibration_only": calibration,
        "generated_at": iso(utcnow()),
    }
    return result


@router.get("/reports/review-summary")
def review_summary(_user: User = Depends(require_roles(*REPORTERS)), db: Session = Depends(get_db)) -> dict:
    """Review coverage over every imported alert, counting each alert once by its current outcome."""
    records = closed_round_records(db)
    labels = Counter(outcome(items)["label"] for items in records.values())
    flat = [r for items in records.values() for r in items]
    total = db.scalar(select(func.count()).select_from(Alert)) or 0
    open_ids = list(db.scalars(select(ReviewRound.id).where(ReviewRound.status == "Open")))
    hidden = db.scalar(select(func.count()).select_from(Feedback).where(Feedback.round_id.in_(open_ids))) if open_ids else 0
    return {
        "total_alerts": total, "reviewed_alerts": len(records), "saved_decisions": len(flat),
        "revisions": sum(r.record_type == "Revision" for r in flat),
        "adjudications": sum(r.record_type == "Adjudication" for r in flat),
        "coverage": round(len(records) / total * 100, 1) if total else 0.0,
        "classifications": [{"label": label, "count": labels.get(label, 0)}
                            for label in (*CLASSIFICATIONS, "Conflicting")],
        "open_round_decisions_hidden": hidden,
    }


@router.get("/conflicts")
def conflict_list(_user: User = Depends(require_roles(*LEAD)), db: Session = Depends(get_db)) -> dict:
    """Conflicting alerts waiting for adjudication, and adjudicated ones, outside open rounds (B-FH-02)."""
    records = closed_round_records(db)
    alerts = {a.id: a for a in db.scalars(select(Alert).where(Alert.id.in_(list(records) or [0])))}
    labels = {r.id: r.label for r in db.scalars(select(ReviewRound))}
    open_items, resolved = [], []
    for alert_id, items in records.items():
        reviews = [r for r in items if r.record_type != "Adjudication"]
        latest = {}
        for r in reviews:
            latest[r.analyst_id] = r
        adjudication = next((r for r in reversed(items) if r.record_type == "Adjudication"), None)
        state = outcome(items)
        if not state["conflicting"] and adjudication is None:
            continue
        alert = alerts[alert_id]
        row = {"alert_id": alert_id, "signature": alert.signature, "severity": alert.severity,
               "round": labels.get(reviews[-1].round_id, "Live") if reviews else "Live",
               "reviews": [{"analyst": r.analyst_username, "classification": r.classification, "reason_code": r.reason_code,
                            "time": iso(r.created_at)} for r in latest.values()],
               "detected": iso(max(r.created_at for r in latest.values())) if latest else None}
        if state["conflicting"]:
            open_items.append(row)
        else:
            resolved.append({**row, "resolution": {"classification": adjudication.classification,
                                                   "by": adjudication.analyst_username, "notes": adjudication.notes,
                                                   "time": iso(adjudication.created_at)}})
    order = lambda r: r["detected"] or ""  # noqa: E731
    return {"open": sorted(open_items, key=order, reverse=True), "resolved": sorted(resolved, key=order, reverse=True)}


@router.get("/status-history")
def status_history(changed_by: str | None = None, date_from: str | None = Query(None, alias="from"),
                   date_to: str | None = Query(None, alias="to"), limit: int = Query(200, ge=1, le=1000),
                   _user: User = Depends(require_roles(*ANALYSTS)), db: Session = Depends(get_db)) -> dict:
    """Read-only list of review-status changes, newest first. Status is not a classification, so changes in an
    open round are shown too; classifications stay hidden there (B-SF-03)."""
    stmt = select(StatusChange, Alert.signature).join(Alert, Alert.id == StatusChange.alert_id)
    if changed_by:
        stmt = stmt.where(StatusChange.username == changed_by)
    try:
        if date_from:
            stmt = stmt.where(StatusChange.time >= datetime.fromisoformat(date_from))
        if date_to:
            stmt = stmt.where(StatusChange.time < datetime.fromisoformat(date_to) + timedelta(days=1))
    except ValueError:
        raise ApiError(400, "invalid_date", "Use dates in the form YYYY-MM-DD.") from None
    rows = db.execute(stmt.order_by(StatusChange.time.desc(), StatusChange.id.desc()).limit(limit)).all()
    people = sorted(db.scalars(select(StatusChange.username).distinct()))
    return {"items": [{"id": c.id, "alert_id": c.alert_id, "signature": signature, "previous": c.previous or "—",
                       "status": c.new, "changed_by": c.username, "time": iso(c.time)} for c, signature in rows],
            "people": people, "open_round": bool(db.scalar(select(ReviewRound.id).where(ReviewRound.status == "Open")))}
