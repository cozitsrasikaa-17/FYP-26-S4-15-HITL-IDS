"""Review rounds (B-SF-01 to B-SF-03): one numbered round per batch, a recorded 20% double-review sample,
a CSV template and CSV import of decisions (B1 is reviewed by CSV, URS 12.7). A closed round is never reopened."""
from __future__ import annotations

import csv
import io
import math
import random
import secrets
from datetime import timedelta

from fastapi import APIRouter, Depends, File, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db, iso, utcnow
from ..deps import ADMIN, EVERYONE, audit, require_roles
from ..errors import ApiError
from ..eve_import import parse_timestamp
from ..models import REVIEW_STATUSES, Alert, AuditEvent, Feedback, ReviewRound, RoundSample, User
from ..reviews import record_row, validate
from .alerts import change_status

router = APIRouter(prefix="/api/rounds", tags=["rounds"])
MAX_CSV_BYTES = 10 * 1024 * 1024
TEMPLATE_COLUMNS = ["alert_id", "double_review", "reviewer_slot", "event_time_utc", "signature", "source", "destination",
                    "analyst", "classification", "reason_code", "confidence", "notes", "status"]


class RoundIn(BaseModel):
    batch: str


def _cell(value) -> str:
    text = "" if value is None else str(value)
    return "'" + text if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text


def round_row(db: Session, r: ReviewRound) -> dict:
    alerts = db.scalar(select(func.count()).select_from(Alert).where(Alert.batch_label == r.batch_label))
    decisions = db.scalar(select(func.count()).select_from(Feedback).where(Feedback.round_id == r.id))
    sample = list(db.scalars(select(RoundSample.alert_id).join(Alert, Alert.id == RoundSample.alert_id).where(Alert.batch_label == r.batch_label, RoundSample.round_id == r.id)))
    done = 0
    if sample:
        reviewers = db.execute(select(Feedback.alert_id, func.count(func.distinct(Feedback.analyst_id)))
                               .where(Feedback.alert_id.in_(sample), Feedback.round_id == r.id, Feedback.record_type != "Adjudication")
                               .group_by(Feedback.alert_id)).all()
        done = sum(1 for _, n in reviewers if n >= 2)
    per_reviewer = db.execute(select(User.username, User.status, func.count()).join(Feedback, Feedback.analyst_id == User.id)
                              .where(Feedback.round_id == r.id).group_by(User.username, User.status)
                              .order_by(func.count().desc(), User.username)).all()
    reviewed = db.scalar(select(func.count(func.distinct(Feedback.alert_id))).where(Feedback.round_id == r.id))
    late = db.scalar(select(func.count()).select_from(AuditEvent).where(
        AuditEvent.round_id == r.id, AuditEvent.event == "Late decision refused"))
    simulated = db.scalar(select(func.count()).select_from(Feedback).where(Feedback.round_id == r.id, Feedback.simulated.is_(True)))
    names = {u.id: u.username for u in db.scalars(select(User).where(User.id.in_([r.opened_by, r.closed_by or 0])))}
    return {"id": r.id, "label": r.label, "batch": r.batch_label, "status": r.status, "opened_at": iso(r.opened_at),
            "closed_at": iso(r.closed_at), "alerts": alerts, "decisions": decisions, "sample_size": len(sample),
            "sample_share": r.sample_share, "sample_seed": r.sample_seed, "double_reviewed": done,
            "reviewed_alerts": reviewed, "simulated": simulated, "late_refused": late,
            "opened_by": names.get(r.opened_by), "closed_by": names.get(r.closed_by),
            "reviewers": [{"username": u, "deactivated": s != "Active", "decisions": n} for u, s, n in per_reviewer]}


def get_round(db: Session, round_id: int) -> ReviewRound:
    r = db.get(ReviewRound, round_id)
    if r is None:
        raise ApiError(404, "not_found", "No such round.")
    return r


@router.get("")
def list_rounds(_user: User = Depends(require_roles(*EVERYONE)), db: Session = Depends(get_db)) -> dict:
    rounds = {r.batch_label: r for r in db.scalars(select(ReviewRound).order_by(ReviewRound.id))}
    limits = settings.params["imports"]
    counts = dict(db.execute(select(Alert.batch_label, func.count()).group_by(Alert.batch_label)).all())
    items = [round_row(db, r) for r in rounds.values()]
    # Wireframe 36: a closed round says how many of its conflicts still need adjudication (B-FH-02).
    from ..reviews import outcome
    from .reports import closed_round_records
    for item in items:
        if item["status"] == "Closed":
            ids = list(db.scalars(select(Alert.id).where(Alert.batch_label == item["batch"])))
            item["open_conflicts"] = sum(1 for rs in closed_round_records(db, ids).values() if rs and outcome(rs)["conflicting"])
    # One row per batch of the manifest (wireframe 36): B5 is the holdout and never gets a round.
    batches = [{"batch": b, "alerts": counts.get(b, 0), "round_id": rounds[b].id if b in rounds else None,
                "holdout": b == limits["holdout_batch"]} for b in limits["batches"]]
    return {"items": items, "batches": batches, "unbatched_alerts": counts.get(None, 0),
            "double_review_share": float(settings.params["rounds"]["double_review_share"])}


def start_round(db: Session, admin: User, batch: str) -> ReviewRound:
    """Open the blind round for a batch and pick its double-review sample (also used by the demo seed)."""
    limits = settings.params["imports"]
    batch = batch.strip().upper()
    if batch not in limits["batches"]:
        raise ApiError(400, "invalid_batch", f"Batch must be one of {', '.join(limits['batches'])}.")
    if batch == limits["holdout_batch"]:
        raise ApiError(409, "holdout_batch", f"{batch} is reserved for the final evaluation and is never reviewed.")
    if db.scalar(select(ReviewRound).where(ReviewRound.batch_label == batch)):
        raise ApiError(409, "round_exists", f"Batch {batch} already has a round.")
    alert_ids = sorted(db.scalars(select(Alert.id).where(Alert.batch_label == batch)))
    if not alert_ids:
        raise ApiError(409, "empty_batch", f"Batch {batch} has no imported alerts yet. Import its EVE file first.")
    # B-SF-03: 20% picked at random for independent double review; the seed is recorded so it can be reproduced.
    share = float(settings.params["rounds"]["double_review_share"])
    seed = secrets.randbits(32)
    sample = random.Random(seed).sample(alert_ids, k=max(1, math.ceil(len(alert_ids) * share)))
    r = ReviewRound(label=f"R{int(batch[1:])}", batch_label=batch, status="Open", opened_by=admin.id,
                    sample_seed=seed, sample_share=share)
    db.add(r)
    db.flush()
    db.add_all([RoundSample(round_id=r.id, alert_id=a) for a in sorted(sample)])
    audit(db, "Round opened", user=admin, target=r.label, after="Open",
          detail=f"Batch {batch} · {len(alert_ids)} alerts · {len(sample)} double-review sample · seed {seed}")
    db.commit()
    return r


@router.post("", status_code=201)
def open_round(body: RoundIn, admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> dict:
    return round_row(db, start_round(db, admin, body.batch))


@router.post("/{round_id}/close")
def close_round(round_id: int, admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> dict:
    r = get_round(db, round_id)
    if r.status == "Closed":
        raise ApiError(409, "round_closed", f"Round {r.label} is already closed and cannot be reopened.")
    r.status, r.closed_at, r.closed_by = "Closed", utcnow(), admin.id
    decisions = db.scalar(select(func.count()).select_from(Feedback).where(Feedback.round_id == r.id))
    audit(db, "Round closed", user=admin, target=r.label, before="Open", after="Closed",
          detail=f"Batch {r.batch_label} · {decisions} decisions · reviewers' decisions are now visible to each other")
    db.commit()
    return round_row(db, r)


@router.get("/{round_id}/template.csv")
def template(round_id: int, _admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> Response:
    """One row per alert in the batch; double-review alerts appear twice, once per reviewer slot."""
    r = get_round(db, round_id)
    sample = set(db.scalars(select(RoundSample.alert_id).join(Alert, Alert.id == RoundSample.alert_id).where(Alert.batch_label == r.batch_label, RoundSample.round_id == r.id)))
    order = list(db.scalars(select(Alert).where(Alert.batch_label == r.batch_label).order_by(Alert.id)))
    random.Random(r.sample_seed or 0).shuffle(order)  # shuffled review order (URS 7.1)
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(TEMPLATE_COLUMNS)
    for a in order:
        for slot in ((1, 2) if a.id in sample else (1,)):
            writer.writerow([_cell(v) for v in (a.id, "yes" if a.id in sample else "no", slot, iso(a.event_time), a.signature,
                                                f"{a.src_ip}:{a.src_port or ''}", f"{a.dest_ip}:{a.dest_port or ''}", "", "", "", "", "", "")])
    return Response(buffer.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="{r.label}-{r.batch_label}-review-template.csv"'})


def _find_alert(db: Session, row: dict) -> Alert | None:
    if (row.get("alert_id") or "").strip():
        try:
            return db.get(Alert, int(row["alert_id"].strip().lstrip("#")))
        except ValueError:
            return None
    # Or the EVE identity: flow ID + signature ID + timestamp (stable before the file is imported).
    when = parse_timestamp((row.get("timestamp") or "").strip())
    try:
        sid = int((row.get("signature_id") or "").strip())
    except ValueError:
        return None
    if when is None:
        return None
    flow = (row.get("flow_id") or "").strip() or "-"
    return db.scalar(select(Alert).where(Alert.dedup_key == f"{flow}|{sid}|{when.isoformat()}"))


@router.post("/{round_id}/feedback-csv", status_code=201)
async def import_feedback(round_id: int, file: UploadFile = File(...), admin: User = Depends(require_roles(*ADMIN)),
                          db: Session = Depends(get_db)) -> dict:
    """Decisions collected offline for an open round. Each row becomes an attributed, simulated feedback record
    exactly as if the analyst had saved it in the review panel; bad rows are listed and skipped."""
    r = get_round(db, round_id)
    if r.status != "Open":
        audit(db, "Late decision refused", user=admin, target=r.label, round_id=r.id,
              detail=f"Decisions CSV {(file.filename or '')[:80]} refused: round closed {iso(r.closed_at)}")
        db.commit()
        raise ApiError(409, "round_closed", f"Round {r.label} is closed. Decisions can no longer be added to it.")
    content = await file.read(MAX_CSV_BYTES + 1)
    if len(content) > MAX_CSV_BYTES:
        raise ApiError(413, "file_too_large", "The CSV exceeds 10 MB.")
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise ApiError(400, "not_csv", "The file is not UTF-8 text.") from None
    reader = csv.DictReader(io.StringIO(text))
    columns = {c.strip().lower() for c in (reader.fieldnames or [])}
    if not {"analyst", "classification", "reason_code"} <= columns or not ({"alert_id"} & columns or {"flow_id", "signature_id", "timestamp"} <= columns):
        raise ApiError(400, "bad_columns", "The CSV needs analyst, classification and reason_code, and either alert_id "
                                           "or flow_id + signature_id + timestamp. Download the template for the layout.")

    users = {u.username: u for u in db.scalars(select(User))}
    base_time = utcnow()
    imported, rejected, skipped_blank = [], [], 0
    for number, raw in enumerate(reader, start=2):
        row = {(k or "").strip().lower(): (v or "").strip() for k, v in raw.items() if k}
        content_text = ",".join(f"{k}={v}" for k, v in row.items() if v)[:500]
        if not row.get("classification") and not row.get("analyst"):
            skipped_blank += 1  # an unfilled template row
            continue
        alert = _find_alert(db, row)
        problem = None
        if alert is None:
            problem = "Alert not found"
        elif alert.batch_label != r.batch_label:
            problem = f"Alert #{alert.id} is not in batch {r.batch_label}"
        user = users.get(row.get("analyst", "").lower())
        if not problem and (user is None or user.status != "Active" or user.role not in ("analyst", "lead")):
            problem = f"Unknown or inactive analyst '{row.get('analyst', '')}'"
        confidence = row.get("confidence") or None
        if not problem:
            problem = validate(row.get("classification", ""), row.get("reason_code", ""), row.get("notes", ""),
                               confidence.capitalize() if confidence else None)
        status = (row.get("status") or "").strip().title().replace("In review", "In Review")
        if not problem and status:  # optional: the review status this analyst set with the decision (A-RS-01)
            if status not in REVIEW_STATUSES:
                problem = "Status must be Unreviewed, In Review or Reviewed"
            elif alert.review_status == "Reviewed" and status != "Reviewed" and user.role != "lead":
                problem = "Only a Senior Analyst / SOC Lead can reopen a reviewed alert"
        if problem:
            rejected.append({"line": number, "reason": problem, "content": content_text})
            continue
        own = db.scalar(select(Feedback).where(Feedback.alert_id == alert.id, Feedback.analyst_id == user.id,
                                               Feedback.record_type != "Adjudication")
                        .order_by(Feedback.created_at.desc(), Feedback.id.desc()).limit(1))
        others = db.scalar(select(func.count()).select_from(Feedback).where(Feedback.alert_id == alert.id, Feedback.analyst_id != user.id))
        record_type = "Revision" if own else ("Independent review" if others else "Original")
        record = Feedback(alert_id=alert.id, analyst_id=user.id, analyst_username=user.username,
                          classification=row["classification"], reason_code=row["reason_code"], notes=row.get("notes", ""),
                          confidence=confidence.capitalize() if confidence else None, record_type=record_type,
                          revision_of=own.id if own else None, round_id=r.id, simulated=True, source="csv",
                          created_at=base_time + timedelta(microseconds=len(imported)))  # keeps file order
        db.add(record)
        db.flush()
        audit(db, "Review saved", user=user, target=alert.ref, round_id=r.id,
              detail=f"{record_type} · {record.classification} · {record.reason_code} · imported by {admin.username} from CSV")
        if status:  # same rules and audit record as the status control in the review panel
            change_status(db, alert, user, status)
        imported.append(record)
    audit(db, "Feedback CSV import", user=admin, target=r.label,
          detail=f"{file.filename} · {len(imported)} imported · {len(rejected)} rejected · {skipped_blank} blank rows")
    db.commit()
    return {"round": round_row(db, r), "imported": len(imported), "rejected": rejected[:500], "rejected_count": len(rejected),
            "blank_rows": skipped_blank, "sample": [record_row(x) for x in imported[:5]]}

# One-time pilot split. Retain both the original import receipts and append-only samples.
@router.post("/split-pilot")
def split_pilot(admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)):
    import json
    from collections import Counter, defaultdict
    from sqlalchemy import text, update
    from ..models import Assignment, BatchRanking, Checkpoint, GroundTruth, StatusChange, SystemState

    def require(ok):
        if not ok:
            raise ApiError(409, "split_unavailable", "Cannot safely split this pilot. Check rounds, review history and flow counts.")

    if db.get_bind().dialect.name == "postgresql":
        db.execute(text("SET LOCAL lock_timeout = '3s'"))
        db.execute(text("LOCK TABLE alerts, review_rounds, round_samples, feedback, assignments, status_changes, "
                        "batch_rankings, checkpoints, ground_truth IN SHARE ROW EXCLUSIVE MODE"))
    key = "pilot_split_v1"
    require(db.get(SystemState, key) is None)
    for model in (BatchRanking, Checkpoint, GroundTruth):
        require(db.scalar(select(model.id).limit(1)) is None)
    rounds = {r.batch_label: r for r in db.scalars(select(ReviewRound))}
    require(set(rounds) == {"B0", "B1"} and all(r.status == "Open" and r.sample_share == .2 for r in rounds.values()))
    rows = db.execute(select(Alert.id, Alert.batch_label, Alert.flow_id, Alert.review_status).order_by(Alert.id)).all()
    original = {a: b for a, b, _, _ in rows}
    require(Counter(original.values()) == {"B0": 5000, "B1": 5000})
    protected = {a for a, _, _, state in rows if state != "Unreviewed"}
    protected.update(db.scalars(select(Feedback.alert_id)))
    protected.update(db.scalars(select(Assignment.alert_id)))
    protected.update(db.scalars(select(StatusChange.alert_id).where(StatusChange.previous.is_not(None))))
    seed = secrets.randbits(32)
    rng = random.Random(seed)
    flows = defaultdict(list)
    for a, _, flow, _ in rows:
        if flow:
            flows[flow].append(a)
    # Choose whole flows before sampling the remaining batches. Bound the subset sum to 1,000.
    candidates = [ids for ids in flows.values() if protected.isdisjoint(ids)]
    rng.shuffle(candidates)
    ways = {0: []}
    for ids in candidates:
        for size in list(ways):
            n = size + len(ids)
            if n <= 1000 and n not in ways:
                ways[n] = ways[size] + ids
        if 1000 in ways:
            break
    require(1000 in ways)
    plan = {"B5": set(ways[1000])}
    samples = {}
    for b, count in (("B0", 1000), ("B1", 2000)):
        ids = {a for a in original if original[a] == b}
        sample = set(db.scalars(select(RoundSample.alert_id).where(RoundSample.round_id == rounds[b].id)))
        require(len(sample) == 1000 and sample <= ids)
        samples[b] = sorted(sample)
        plan[b] = set()
        for pool, target in ((sample, count // 5), (ids - sample, count * 4 // 5)):
            keep = pool & protected
            available = sorted(pool - keep - plan["B5"])
            require(0 <= target - len(keep) <= len(available))
            plan[b].update(keep, rng.sample(available, target - len(keep)))
    rest = sorted(set(original).difference(*plan.values()))
    require(len(rest) == 6000 and protected.isdisjoint(rest))
    rng.shuffle(rest)
    for i in range(3):
        plan[f"B{i+2}"] = set(rest[i*2000:(i+1)*2000])
    backup = dict(original=original, samples=samples, seed=seed, protected=sorted(protected))
    db.add(SystemState(key=key, value=json.dumps(backup)))
    db.flush()
    for b in ("B2", "B3", "B4", "B5"):
        db.execute(update(Alert).where(Alert.id.in_(plan[b])).values(batch_label=b))
    counts = dict(db.execute(select(Alert.batch_label, func.count()).group_by(Alert.batch_label)).all())
    require(counts == {b: len(ids) for b, ids in plan.items()})
    audit(db, "Pilot batches split", user=admin, target=key, detail=f"Original assignments and samples saved. Split seed {seed}. {counts}")
    db.commit()
    return counts
