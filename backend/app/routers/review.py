"""Review Management for the Senior Analyst / SOC Lead (wireframes 28–30, 39–42): priority overrides (C-RP-04),
Needs Investigation assignment (B-FH-03), candidate recurring groups (C-AV-08) and flagged feedback (NFR-SEC-13)."""
from __future__ import annotations

import json
from collections import Counter, defaultdict
from datetime import timedelta

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db, iso, utcnow
from ..deps import LEAD, audit, require_roles
from ..errors import ApiError
from ..flags import RULE_TEXT, flag_status, rules, scan
from ..models import (Alert, Assignment, Checkpoint, CheckpointLabel, Feedback, FeedbackFlag, FlagDecision, GroupDecision,
                      ModelVersion, PriorityRecord, ReviewRound, User)
from ..reviews import RESOLVED, outcome
from .reports import closed_round_records

router = APIRouter(prefix="/api", tags=["review"])


def get_alert(db: Session, alert_id: int) -> Alert:
    alert = db.get(Alert, alert_id)
    if alert is None:
        raise ApiError(404, "not_found", "No such alert.")
    return alert


# ---------------------------------------------------------------- priority override (C-RP-04, wireframes 28–30)

class OverrideIn(BaseModel):
    priority: float | str | None = None
    reason: str = ""


def _record(db: Session, alert: Alert, event: str, user: User, reason: str) -> None:
    db.add(PriorityRecord(alert_id=alert.id, event=event, s_base=alert.s_base, a_learned=alert.a_learned,
                          s_final=alert.s_final if alert.s_final is not None else alert.s_base,
                          model_version=alert.model_version, weights_version=alert.weights_version,
                          override=alert.override_priority, reason=reason[:300], username=user.username))


@router.post("/alerts/{alert_id}/override")
def set_override(alert_id: int, body: OverrideIn, user: User = Depends(require_roles(*LEAD)),
                 db: Session = Depends(get_db)) -> dict:
    alert = get_alert(db, alert_id)
    reason = (body.reason or "").strip()
    errors = {}
    try:
        value = float(body.priority) if body.priority not in (None, "") else None
    except (TypeError, ValueError):
        value = None
    if value is None or not 0 <= value <= 100:
        errors["priority"] = "Enter a value from 0 to 100."
    if not reason:
        errors["reason"] = "A reason is required."
    elif len(reason) > 300:
        errors["reason"] = "Keep the reason under 300 characters."
    if errors:
        raise ApiError(400, "override_refused", "Nothing was saved.", fields=errors)
    before = alert.effective_priority
    alert.override_priority, alert.override_reason = round(value, 1), reason
    alert.override_by, alert.override_at = user.username, utcnow()
    _record(db, alert, "manual override set", user, reason)
    audit(db, "Priority override set", user=user, target=alert.ref, before=f"{before:g}" if before is not None else None,
          after=f"{alert.override_priority:g}", detail=f"Calculated priority {alert.s_final:g} kept · reason: {reason}")
    db.commit()
    return override_row(alert)


@router.delete("/alerts/{alert_id}/override")
def remove_override(alert_id: int, user: User = Depends(require_roles(*LEAD)), db: Session = Depends(get_db)) -> dict:
    alert = get_alert(db, alert_id)
    if alert.override_priority is None:
        raise ApiError(409, "no_override", "This alert has no priority override.")
    before, old_reason = alert.override_priority, alert.override_reason
    alert.override_priority = alert.override_reason = alert.override_by = alert.override_at = None
    _record(db, alert, "manual override removed", user, f"Removed override {before:g} ({old_reason})")
    audit(db, "Priority override removed", user=user, target=alert.ref, before=f"{before:g}", after=f"{alert.s_final:g}",
          detail=f"Calculated priority applies again · override reason was: {old_reason}")
    db.commit()
    return override_row(alert)


def override_row(alert: Alert) -> dict:
    return {"alert_id": alert.id, "calculated": alert.s_final, "override": alert.override_priority,
            "reason": alert.override_reason, "by": alert.override_by, "at": iso(alert.override_at),
            "effective": alert.effective_priority}


# ---------------------------------------------------------------- Needs Investigation (B-FH-03, wireframe 41)

def latest_assignments(db: Session) -> dict[int, Assignment]:
    out: dict[int, Assignment] = {}
    for a in db.scalars(select(Assignment).order_by(Assignment.id)):
        out[a.alert_id] = a
    return out


def open_needs_investigation(db: Session) -> list[tuple[Alert, Feedback]]:
    """Alerts whose current outcome is Needs Investigation, oldest decision first (closed rounds and live reviews)."""
    records = closed_round_records(db)
    rows = []
    for alert_id, items in records.items():
        state = outcome(items)
        if state["label"] == "Needs Investigation" and state["record"] is not None:
            rows.append((alert_id, state["record"]))
    alerts = {a.id: a for a in db.scalars(select(Alert).where(Alert.id.in_([i for i, _ in rows] or [0])))}
    return sorted(((alerts[i], r) for i, r in rows), key=lambda x: (x[1].created_at, x[0].id))


def assigned_to(db: Session, user: User) -> list[int]:
    """Alert ids in this analyst's Assigned to me list: assigned to them and not yet resolved by them (B-FH-03)."""
    mine = {a.alert_id: a for a in latest_assignments(db).values() if a.analyst_id == user.id}
    if not mine:
        return []
    resolved = {(f.alert_id) for f in db.scalars(select(Feedback).where(
        Feedback.alert_id.in_(list(mine)), Feedback.analyst_id == user.id, Feedback.classification.in_(RESOLVED)))
        if f.created_at >= mine[f.alert_id].created_at}
    return sorted(set(mine) - resolved)


def analyst_choices(db: Session, assignments: dict[int, Assignment], open_ids: set[int]) -> list[dict]:
    counts = Counter(a.analyst_username for i, a in assignments.items() if i in open_ids)
    return [{"username": u.username, "display_name": u.display_name, "assigned": counts.get(u.username, 0)}
            for u in db.scalars(select(User).where(User.role == "analyst", User.status != "Deactivated").order_by(User.username))]


@router.get("/review/needs-investigation")
def needs_investigation(_lead: User = Depends(require_roles(*LEAD)), db: Session = Depends(get_db)) -> dict:
    items = open_needs_investigation(db)
    assignments = latest_assignments(db)
    now = utcnow()
    rows, ages = [], Counter()
    for alert, record in items:
        age = (now - record.created_at).total_seconds() / 86400
        ages["0–1 day" if age < 1 else "1–3 days" if age < 3 else "3–5 days" if age <= 5 else "over 5 days"] += 1
        a = assignments.get(alert.id)
        rows.append({"alert_id": alert.id, "signature": alert.signature, "classified_by": record.analyst_username,
                     "note": record.notes, "reason_code": record.reason_code, "since": iso(record.created_at),
                     "age_days": int(age), "assigned_to": a.analyst_username if a else None,
                     "assigned_at": iso(a.created_at) if a else None})
    open_ids = {alert.id for alert, _ in items}
    analysts = analyst_choices(db, assignments, open_ids)
    unassigned = sum(1 for r in rows if not r["assigned_to"])
    return {"items": rows, "analysts": analysts,
            "by_age": [{"label": k, "count": ages.get(k, 0)} for k in ("0–1 day", "1–3 days", "3–5 days", "over 5 days")],
            "workload": [{"label": a["username"], "count": a["assigned"]} for a in analysts] + [{"label": "Unassigned", "count": unassigned}]}


class AssignIn(BaseModel):
    analyst: str


@router.post("/review/needs-investigation/{alert_id}/assign")
def assign(alert_id: int, body: AssignIn, lead: User = Depends(require_roles(*LEAD)), db: Session = Depends(get_db)) -> dict:
    alert = get_alert(db, alert_id)
    if alert.id not in {a.id for a, _ in open_needs_investigation(db)}:
        raise ApiError(409, "not_needs_investigation", "Only alerts whose latest classification is Needs Investigation can be assigned.")
    analyst = db.scalar(select(User).where(User.username == body.analyst))
    if analyst is None or analyst.role != "analyst" or analyst.status == "Deactivated":
        raise ApiError(400, "invalid_assignee", "Choose an active Security Analyst.")
    current = latest_assignments(db).get(alert.id)
    if current and current.analyst_id == analyst.id:
        raise ApiError(400, "no_changes", f"{alert.ref} is already assigned to {analyst.username}.")
    db.add(Assignment(alert_id=alert.id, analyst_id=analyst.id, analyst_username=analyst.username, assigned_by=lead.username))
    audit(db, "Reassigned" if current else "Assigned", user=lead, target=alert.ref,
          before=current.analyst_username if current else "Unassigned", after=analyst.username,
          detail="Needs Investigation follow-up · appears in the analyst's Assigned to me list")
    db.commit()
    return {"alert_id": alert.id, "assigned_to": analyst.username}


# ---------------------------------------------------------------- candidate recurring groups (C-AV-08, wireframe 42)

def _group_key(a: Alert) -> tuple[int, str, str]:
    return (a.signature_id, a.src_zone, a.protocol)


def candidate_groups(db: Session) -> list[dict]:
    cfg = settings.params.get("groups", {"min_alerts": 20, "min_fp_labels": 10, "min_checkpoints": 2})
    alerts = list(db.scalars(select(Alert)))
    groups: dict[tuple, list[Alert]] = defaultdict(list)
    for a in alerts:
        groups[_group_key(a)].append(a)
    checkpoints = list(db.scalars(select(Checkpoint).order_by(Checkpoint.id)))
    versions = {m.checkpoint_id: m.version for m in db.scalars(select(ModelVersion).where(ModelVersion.version.is_not(None)))}
    labels: dict[int, dict[int, str]] = defaultdict(dict)  # checkpoint -> alert -> label
    for l in db.scalars(select(CheckpointLabel)):
        labels[l.checkpoint_id][l.alert_id] = l.label
    ni_times: dict[int, list] = defaultdict(list)
    for f in db.scalars(select(Feedback).where(Feedback.classification == "Needs Investigation")):
        ni_times[f.alert_id].append(f.created_at)
    decisions: dict[str, GroupDecision] = {}
    for d in db.scalars(select(GroupDecision).order_by(GroupDecision.id)):
        decisions[d.pattern] = d
    out = []
    for key, members in groups.items():
        if len(members) < cfg["min_alerts"] or any(m.severity == 1 for m in members):
            continue
        ids = {m.id for m in members}
        series, seen_ct = [], False
        for c in checkpoints:
            group_labels = [lab for aid, lab in labels[c.id].items() if aid in ids]
            seen_ct = seen_ct or "Confirmed Threat" in group_labels
            fp = sum(1 for lab in group_labels if lab == "False Positive")
            ni = sum(1 for aid in ids if aid not in labels[c.id] and any(t < c.cutoff for t in ni_times.get(aid, [])))
            if group_labels or ni:
                series.append({"checkpoint": c.version, "model": versions.get(c.id), "fp_labels": fp, "needs_investigation": ni})
        fp_now = series[-1]["fp_labels"] if series else 0
        if seen_ct or fp_now < cfg["min_fp_labels"] or len([s for s in series if s["fp_labels"]]) < cfg["min_checkpoints"]:
            continue
        sample = members[0]
        pattern = f"{sample.signature} · {sample.src_zone} · {sample.protocol}"
        decision = decisions.get(pattern)
        status = "Candidate"
        if decision and decision.decision == "Approved":
            status = "Approved"
        elif decision and decision.decision == "Rejected":
            status = "Rejected" if fp_now <= decision.fp_labels else "Candidate"  # back after a new eligible label
        out.append({"pattern": pattern, "signature_id": key[0], "src_zone": key[1], "protocol": key[2],
                    "alerts": len(members), "fp_labels": fp_now, "needs_investigation": series[-1]["needs_investigation"] if series else 0,
                    "checkpoints": len([s for s in series if s["fp_labels"]]), "series": series, "status": status,
                    "decision": {"decision": decision.decision, "reason": decision.reason, "by": decision.decided_by,
                                 "time": iso(decision.created_at)} if decision else None})
    return sorted(out, key=lambda g: (g["status"] != "Candidate", -g["alerts"]))


@router.get("/review/groups")
def list_groups(_lead: User = Depends(require_roles(*LEAD)), db: Session = Depends(get_db)) -> dict:
    cfg = settings.params.get("groups", {})
    recent = list(db.scalars(select(GroupDecision).order_by(GroupDecision.id.desc()).limit(3)))
    return {"items": candidate_groups(db), "rules": cfg,
            "recent": [{"pattern": d.pattern, "decision": d.decision, "reason": d.reason, "by": d.decided_by,
                        "time": iso(d.created_at)} for d in recent]}


class GroupIn(BaseModel):
    pattern: str
    decision: str
    reason: str = ""


@router.post("/review/groups")
def decide_group(body: GroupIn, lead: User = Depends(require_roles(*LEAD)), db: Session = Depends(get_db)) -> dict:
    if body.decision not in ("Approved", "Rejected"):
        raise ApiError(400, "invalid_decision", "Choose Approve grouping or Reject.")
    reason = body.reason.strip()
    if not reason:
        raise ApiError(400, "reason_required", "A reason is required.", fields={"reason": "A reason is required."})
    group = next((g for g in candidate_groups(db) if g["pattern"] == body.pattern), None)
    if group is None:
        raise ApiError(404, "not_found", "That pattern no longer qualifies as a candidate group.")
    if group["status"] != "Candidate":
        raise ApiError(409, "already_decided", f"This group is already {group['status'].lower()}.")
    db.add(GroupDecision(pattern=group["pattern"], signature_id=group["signature_id"], src_zone=group["src_zone"],
                         protocol=group["protocol"], decision=body.decision, reason=reason[:500], alerts=group["alerts"],
                         fp_labels=group["fp_labels"], decided_by=lead.username))
    audit(db, "Group approved" if body.decision == "Approved" else "Group rejected", user=lead, target=group["pattern"][:120],
          before="Candidate", after=body.decision, detail=f"{group['alerts']} alerts · {group['fp_labels']} FP labels · reason: {reason}")
    db.commit()
    return {"pattern": group["pattern"], "status": body.decision}


# ---------------------------------------------------------------- flagged feedback (NFR-SEC-13, wireframe 39)

def _flag_row(flag: FeedbackFlag, decision: FlagDecision | None) -> dict:
    return {"id": flag.id, "code": flag.code, "rule": flag.rule, "rule_text": RULE_TEXT.get(flag.rule, flag.rule),
            "reviewer": flag.reviewer, "pattern": flag.pattern, "records": len(json.loads(flag.records)),
            "raised_at": iso(flag.raised_at),
            "status": "Open" if decision is None else ("Cleared" if decision.decision == "Cleared" else "Kept excluded"),
            "decision": {"decision": decision.decision, "reason": decision.reason, "by": decision.decided_by,
                         "time": iso(decision.created_at)} if decision else None}


@router.get("/review/flags")
def list_flags(_lead: User = Depends(require_roles(*LEAD)), db: Session = Depends(get_db)) -> dict:
    if scan(db):
        db.commit()
    status = flag_status(db)
    flags = list(db.scalars(select(FeedbackFlag).order_by(FeedbackFlag.id.desc())))
    return {"items": [_flag_row(f, status.get(f.id)) for f in flags], "rules": rules(), "rule_text": RULE_TEXT}


@router.get("/review/flags/{flag_id}")
def flag_detail(flag_id: int, _lead: User = Depends(require_roles(*LEAD)), db: Session = Depends(get_db)) -> dict:
    flag = db.get(FeedbackFlag, flag_id)
    if flag is None:
        raise ApiError(404, "not_found", "No such flag.")
    ids = json.loads(flag.records)
    records = list(db.scalars(select(Feedback).where(Feedback.id.in_(ids)).order_by(Feedback.created_at)))
    alerts = {a.id: a for a in db.scalars(select(Alert).where(Alert.id.in_([r.alert_id for r in records] or [0])))}
    rounds = {r.id: r.label for r in db.scalars(select(ReviewRound))}
    # decisions per 10 minutes for this reviewer around the flag (the flagged ones counted separately)
    start = records[0].created_at - timedelta(minutes=40) if records else flag.raised_at
    end = records[-1].created_at + timedelta(minutes=30) if records else flag.raised_at
    start = start.replace(minute=start.minute - start.minute % 10, second=0, microsecond=0)
    around = list(db.scalars(select(Feedback).where(Feedback.analyst_username == flag.reviewer,
                                                    Feedback.created_at >= start, Feedback.created_at <= end)))
    buckets: dict[str, list[int]] = {}
    t = start
    while t <= end:
        buckets[t.strftime("%H:%M")] = [0, 0]
        t += timedelta(minutes=10)
    flagged = set(ids)
    for r in around:
        key = r.created_at.replace(minute=r.created_at.minute - r.created_at.minute % 10, second=0, microsecond=0).strftime("%H:%M")
        if key in buckets:
            buckets[key][1 if r.id in flagged else 0] += 1
    month = utcnow() - timedelta(days=30)
    mine = list(db.scalars(select(Feedback).where(Feedback.analyst_username == flag.reviewer, Feedback.created_at >= month)))
    others = Counter(f.analyst_username for f in db.scalars(select(Feedback).where(
        Feedback.created_at >= month, Feedback.analyst_username != flag.reviewer,
        Feedback.round_id.in_([r.round_id for r in records if r.round_id] or [0]))))
    high_fp = sum(1 for f in mine if f.classification == "False Positive" and alerts.get(f.alert_id) is not None
                  and alerts[f.alert_id].severity == 1)
    signatures = Counter(alerts[r.alert_id].signature for r in records if r.alert_id in alerts)
    checkpoints = [c.version for c in db.scalars(select(Checkpoint).where(Checkpoint.cutoff > flag.raised_at))]
    return {**_flag_row(flag, flag_status(db).get(flag.id)),
            "chart": [{"time": k, "other": v[0], "flagged": v[1]} for k, v in buckets.items()],
            "alert_refs": [f"#{r.alert_id}" for r in records],
            "signatures": [s for s, _ in signatures.most_common(3)],
            "rounds": sorted({rounds[r.round_id] for r in records if r.round_id in rounds}),
            "stats": {"decisions_30d": len(mine), "high_severity_fp_30d": high_fp,
                      "same_round_others": dict(others)},
            "left_out_of": checkpoints}


class FlagIn(BaseModel):
    decision: str
    reason: str = ""


@router.post("/review/flags/{flag_id}")
def decide_flag(flag_id: int, body: FlagIn, lead: User = Depends(require_roles(*LEAD)), db: Session = Depends(get_db)) -> dict:
    flag = db.get(FeedbackFlag, flag_id)
    if flag is None:
        raise ApiError(404, "not_found", "No such flag.")
    if body.decision not in ("Cleared", "Excluded"):
        raise ApiError(400, "invalid_decision", "Choose Clear the flag or Keep them excluded.")
    reason = body.reason.strip()
    if not reason:
        raise ApiError(400, "reason_required", "A reason is required.", fields={"reason": "A reason is required."})
    current = flag_status(db).get(flag.id)
    db.add(FlagDecision(flag_id=flag.id, decision=body.decision, reason=reason[:500], decided_by=lead.username))
    audit(db, "Flag cleared" if body.decision == "Cleared" else "Flag kept excluded", user=lead, target=flag.code,
          before=current.decision if current else "Open", after=body.decision,
          detail=f"{flag.reviewer} · {flag.pattern} · reason: {reason}")
    db.commit()
    return _flag_row(flag, flag_status(db).get(flag.id))


# ---------------------------------------------------------------- tab counts

@router.get("/review/summary")
def summary(_lead: User = Depends(require_roles(*LEAD)), db: Session = Depends(get_db)) -> dict:
    records = closed_round_records(db)
    conflicts = sum(1 for items in records.values() if outcome(items)["conflicting"])
    status = flag_status(db)
    return {"conflicts": conflicts, "needs_investigation": len(open_needs_investigation(db)),
            "candidate_groups": sum(1 for g in candidate_groups(db) if g["status"] == "Candidate"),
            "open_flags": sum(1 for d in status.values() if d is None),
            "excluded_feedback": db.scalar(select(func.count()).select_from(FlagDecision)) or 0}
