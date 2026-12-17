"""Suspicious-feedback rules (NFR-SEC-13, B-RP-02, wireframe 39). A flag holds the feedback records that matched a
rule. Flagged records stay out of learning until a Senior Analyst / SOC Lead clears the flag; keeping them excluded
is also recorded. Only decisions saved in the review form are checked: rows imported from a decisions CSV carry the
import time, not the time each decision was made, so time-based rules would misfire on them."""
from __future__ import annotations

import json
from collections import defaultdict
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import settings
from .models import Alert, FeedbackFlag, FlagDecision, Feedback

RULE_TEXT = {
    "high_severity_fp": "many high-severity alerts reclassified as False Positive in a short time",
    "rapid_decisions": "many decisions faster than a reviewer can normally read the alerts",
    "threat_reversals": "many Confirmed Threat decisions revised to False Positive in one session",
}


def rules() -> dict:
    return settings.params.get("flags", {
        "high_severity_fp": {"count": 5, "minutes": 15}, "rapid_decisions": {"count": 10, "minutes": 2},
        "threat_reversals": {"count": 5, "minutes": 60}})


def flag_status(db: Session) -> dict[int, FlagDecision | None]:
    latest: dict[int, FlagDecision | None] = {f: None for f in db.scalars(select(FeedbackFlag.id))}
    for d in db.scalars(select(FlagDecision).order_by(FlagDecision.id)):
        latest[d.flag_id] = d
    return latest


def excluded_feedback_ids(db: Session) -> set[int]:
    """Records of flags that are still open or that the Senior Analyst kept excluded."""
    status = flag_status(db)
    out: set[int] = set()
    for flag in db.scalars(select(FeedbackFlag)):
        decision = status.get(flag.id)
        if decision is None or decision.decision == "Excluded":
            out.update(json.loads(flag.records))
    return out


def _windows(records: list[Feedback], count: int, minutes: int, taken: set[int]) -> list[list[Feedback]]:
    """Greedy sliding windows: each run of at least `count` records within `minutes` becomes one group."""
    found, i = [], 0
    span = timedelta(minutes=minutes)
    while i < len(records):
        j = i
        while j + 1 < len(records) and records[j + 1].created_at - records[i].created_at <= span:
            j += 1
        group = [r for r in records[i:j + 1] if r.id not in taken]
        if len(group) >= count:
            found.append(group)
            i = j + 1
        else:
            i += 1
    return found


def _minutes(group: list[Feedback]) -> int:
    return max(1, round((group[-1].created_at - group[0].created_at).total_seconds() / 60))


def scan(db: Session, reviewer_id: int | None = None) -> list[FeedbackFlag]:
    """Look for new matches and store them as flags. Records already in a flag of the same rule are not flagged again."""
    stmt = (select(Feedback, Alert.severity).join(Alert, Alert.id == Feedback.alert_id)
            .where(Feedback.source == "ui", Feedback.record_type != "Adjudication").order_by(Feedback.created_at, Feedback.id))
    if reviewer_id is not None:
        stmt = stmt.where(Feedback.analyst_id == reviewer_id)
    by_reviewer: dict[str, list[tuple[Feedback, int]]] = defaultdict(list)
    for record, severity in db.execute(stmt):
        by_reviewer[record.analyst_username].append((record, severity))
    if not by_reviewer:
        return []
    taken: dict[str, set[int]] = defaultdict(set)
    for flag in db.scalars(select(FeedbackFlag)):
        taken[flag.rule].update(json.loads(flag.records))
    by_id = {r.id: r for rows in by_reviewer.values() for r, _ in rows}
    number = len(list(db.scalars(select(FeedbackFlag.id))))
    new: list[FeedbackFlag] = []
    cfg = rules()
    for reviewer, rows in by_reviewer.items():
        records = [r for r, _ in rows]
        candidates = {
            "high_severity_fp": [r for r, sev in rows if sev == 1 and r.classification == "False Positive"],
            "rapid_decisions": records,
            "threat_reversals": [r for r in records if r.record_type == "Revision" and r.classification == "False Positive"
                                 and r.revision_of in by_id and by_id[r.revision_of].classification == "Confirmed Threat"],
        }
        active_minutes = len({r.created_at.replace(second=0, microsecond=0) for r in records}) or 1
        pace = max(1, round(len(records) / active_minutes))
        for rule, pool in candidates.items():
            c = cfg.get(rule)
            if not c:
                continue
            for group in _windows(pool, int(c["count"]), int(c["minutes"]), taken[rule]):
                n, mins = len(group), _minutes(group)
                pattern = {
                    "high_severity_fp": f"{n} high-severity alerts marked False Positive within {mins} minutes",
                    "rapid_decisions": f"{n} decisions in {mins} minutes (usual pace: about {pace} per minute)",
                    "threat_reversals": f"{n} Confirmed Threat decisions revised to False Positive in one session",
                }[rule]
                number += 1
                flag = FeedbackFlag(code=f"F-{number:02d}", rule=rule, reviewer=reviewer, pattern=pattern,
                                    records=json.dumps([r.id for r in group]), raised_at=group[-1].created_at)
                db.add(flag)
                taken[rule].update(r.id for r in group)
                new.append(flag)
    if new:
        db.flush()
    return new
