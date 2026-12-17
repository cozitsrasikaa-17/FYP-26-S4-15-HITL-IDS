"""Senior Analyst / SOC Lead analytics on live data: ML Insights (wireframe 52, PUM 4.11), Before / After (45, C-AN-02),
Analyst View (46, C-AN-01), Heatmap (47, C-AN-03)."""
from __future__ import annotations

import csv
import io
import json
import math
import statistics
from collections import Counter, defaultdict
from datetime import date, timedelta

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db, iso, utcnow
from ..deps import LEAD, require_roles
from ..errors import ApiError
from ..learning import active_model, encode, load_verified, raw_features, walk
from ..models import Alert, Checkpoint, CheckpointLabel, Feedback, ImportBatch, ModelVersion, PriorityRecord, ReviewRound, User
from ..scoring import zone_map
from ..reviews import outcome
from .analytics import _day, alerts_in_days
from .reports import closed_round_records

router = APIRouter(prefix="/api/insights", tags=["insights"])
FEATURE_NAMES = {"severity": "Original severity", "category": "Category", "signature_id": "Signature (top N)",
                 "src_zone": "Source zone", "dest_zone": "Destination zone", "dest_port_group": "Dest. port group",
                 "protocol": "Protocol", "recurrence": "Recurrence"}
ACTIVATION_EVENTS = ("Model activated", "Model restored", "Baseline fallback")


def _c() -> float:
    return float(settings.params["learning"]["adjustment_c"])


def _support() -> int:
    return int(settings.params["learning"]["leaf_support"])


# ---------------------------------------------------------------- ML Insights (wireframe 52)

@router.get("/model")
def model_insights(version: str | None = None, _lead: User = Depends(require_roles(*LEAD)), db: Session = Depends(get_db)) -> dict:
    run = db.scalar(select(ModelVersion).where(ModelVersion.version == version)) if version else active_model(db)
    if run is None:
        return {"model": None, "message": "No validated model is active, so the queue uses S_base. ML Insights appear after a model is activated."}
    artifact = load_verified(run)
    tree, columns = artifact["tree"], artifact["encoder"]["columns"]
    names = dict(db.execute(select(Alert.signature_id, Alert.signature).distinct()).all())

    def describe(column: str) -> tuple[str, str, str]:
        """(question, left label, right label) for a split."""
        if "=" in column:
            feature, value = column.split("=", 1)
            shown = names.get(int(value), value) if feature == "signature_id" and value.isdigit() else value
            question = {"signature_id": "signature (top N)?"}.get(feature, f"{FEATURE_NAMES.get(feature, feature).lower()}?")
            return question, "other", shown
        return f"{FEATURE_NAMES.get(column, column).lower()}?", "≤ {t:g}", "> {t:g}"

    nodes, leaves = [], []

    def visit(node: int, depth: int, path: list[str]) -> None:
        left, right = tree["left"][node], tree["right"][node]
        n, p = tree["samples"][node], round(tree["p_threat"][node], 4)
        if left == -1:
            adjust = round(_c() * (2 * p - 1), 1) if n >= _support() else 0.0
            leaves.append({"leaf": node, "path": path, "n": n, "p": p, "a_learned": adjust, "low_support": n < _support()})
            nodes.append({"id": node, "depth": depth, "leaf": True, "n": n, "p": p})
            return
        column = columns[tree["feature"][node]]
        question, left_label, right_label = describe(column)
        threshold = tree["threshold"][node]
        left_label, right_label = left_label.format(t=threshold), right_label.format(t=threshold)
        nodes.append({"id": node, "depth": depth, "leaf": False, "question": question, "left": left, "right": right,
                      "left_label": left_label, "right_label": right_label, "n": n})
        visit(left, depth + 1, path + [f"{question.rstrip('?')} {left_label}" if left_label.startswith(("≤", ">")) else f"not {right_label}"])
        visit(right, depth + 1, path + [right_label if "=" in column else f"{question.rstrip('?')} {right_label}"])

    visit(0, 0, [])
    metrics = json.loads(run.metrics or "{}")
    totals: Counter = Counter()
    for item in metrics.get("feature_importances", []):
        totals[item["feature"].split("=", 1)[0]] += item["importance"]
    importance = [{"feature": FEATURE_NAMES[f], "importance": round(totals.get(f, 0.0), 4)} for f in FEATURE_NAMES]
    importance.sort(key=lambda r: -r["importance"])
    # calibration on the validation partition: the latest 20% of the snapshot's labels by event time (C-LN-02)
    labels = list(db.scalars(select(CheckpointLabel).where(CheckpointLabel.checkpoint_id == run.checkpoint_id)))
    alerts = {a.id: a for a in db.scalars(select(Alert).where(Alert.id.in_([l.alert_id for l in labels] or [0])))}
    ordered = sorted(labels, key=lambda l: (alerts[l.alert_id].event_time, l.alert_id))
    val = ordered[-max(1, math.ceil(len(ordered) * settings.params["learning"]["validation_share"])):] if ordered else []
    bins = defaultdict(list)
    for l in val:
        p = walk(artifact, encode(raw_features(alerts[l.alert_id]), artifact["encoder"]))["p"]
        bins[min(4, int(p * 5))].append((p, l.label == "Confirmed Threat"))
    calibration = [{"predicted": round(statistics.mean(p for p, _ in items), 3),
                    "observed": round(sum(1 for _, y in items if y) / len(items), 3), "n": len(items)}
                   for _, items in sorted(bins.items())]
    example = db.scalar(select(Alert).where(Alert.model_version == run.version, Alert.leaf_support >= _support())
                        .order_by(Alert.s_final.desc(), Alert.id).limit(1)) if run.active else None
    return {"model": {"version": run.version, "active": run.active, "checkpoint": run.checkpoint.version,
                      "leaves": len(leaves), "depth": metrics.get("depth", run.parameters and json.loads(run.parameters).get("max_depth"))},
            "nodes": nodes, "leaves": sorted(leaves, key=lambda r: -r["n"]), "importance": importance,
            "calibration": calibration, "validation_labels": len(val), "c": _c(), "support": _support(),
            "example": {"alert_id": example.id, "leaf": example.leaf_id, "n": example.leaf_support, "p": example.p_threat,
                        "a_learned": example.a_learned} if example else None,
            "versions": [m.version for m in db.scalars(select(ModelVersion).where(ModelVersion.status == "Validated").order_by(ModelVersion.id))]}


# ---------------------------------------------------------------- Before / After (wireframe 45, C-AN-02)

def _activations(db: Session) -> list[tuple]:
    rows = db.execute(select(PriorityRecord.time, PriorityRecord.event, PriorityRecord.model_version)
                      .where(PriorityRecord.event.in_(ACTIVATION_EVENTS)).distinct().order_by(PriorityRecord.time)).all()
    return [tuple(r) for r in rows]


def _change_rows(db: Session, when) -> tuple[list[dict], str | None]:
    after = {r.alert_id: r for r in db.scalars(select(PriorityRecord).where(PriorityRecord.time == when,
                                                                           PriorityRecord.event.in_(ACTIVATION_EVENTS)))}
    before: dict[int, PriorityRecord] = {}
    for r in db.scalars(select(PriorityRecord).where(PriorityRecord.time < when).order_by(PriorityRecord.time, PriorityRecord.id)):
        before[r.alert_id] = r
    previous = None
    rows = []
    for aid, r in after.items():
        b = before.get(aid)
        if b is None:
            continue
        previous = previous or b.model_version
        rows.append({"alert_id": aid, "before": b.s_final, "after": r.s_final, "delta": round(r.s_final - b.s_final, 2),
                     "a_learned": r.a_learned})
    for key in ("before", "after"):
        for rank, row in enumerate(sorted(rows, key=lambda x: (-x[key], x["alert_id"])), 1):
            row[f"rank_{key}"] = rank
    return rows, previous


@router.get("/before-after")
def before_after(_lead: User = Depends(require_roles(*LEAD)), db: Session = Depends(get_db)) -> dict:
    events = _activations(db)
    if not events:
        return {"activation": None, "message": "No model has been activated yet, so there is nothing to compare."}
    when, event, version = events[-1]
    rows, previous = _change_rows(db, when)
    total = db.scalar(select(PriorityRecord.alert_id).where(PriorityRecord.time == when).limit(1)) is not None
    step = settings.params["learning"]["change_points"]
    rose = [r for r in rows if r["delta"] >= step]
    fell = [r for r in rows if r["delta"] <= -step]
    bins = Counter(max(-40, min(40, int(round(r["delta"] / 5.0) * 5))) for r in rows)
    signatures = dict(db.execute(select(Alert.id, Alert.signature).where(Alert.id.in_([r["alert_id"] for r in rows] or [0]))).all())
    top = sorted(rows, key=lambda r: r["rank_after"])[:20]
    outliers = sorted(rows, key=lambda r: -abs(r["rank_before"] - r["rank_after"]))[:3]
    signal = []
    for t, ev, ver in events:
        if ev == "Baseline fallback":
            continue
        rs, _ = _change_rows(db, t)
        signal.append({"version": ver, "rose": sum(1 for r in rs if r["delta"] >= step), "fell": sum(1 for r in rs if r["delta"] <= -step),
                       "suggests_fp": sum(1 for r in rs if (r["a_learned"] or 0) < 0),
                       "no_adjustment": sum(1 for r in rs if r["a_learned"] == 0)})
    alerts_now = db.scalar(select(func.count()).select_from(Alert))
    return {"activation": {"event": event, "version": version or "baseline", "previous": previous or "baseline",
                           "time": iso(when)} if total else None,
            "rose": len(rose), "fell": len(fell), "same": len(rows) - len(rose) - len(fell), "compared": len(rows),
            "not_compared": (alerts_now or 0) - len(rows), "threshold": step,
            "histogram": [{"delta": k, "count": bins.get(k, 0)} for k in range(-40, 45, 5)],
            "scatter": [[r["rank_before"], r["rank_after"]] for r in rows[:400]],
            "outliers": [{"alert_id": r["alert_id"], "rank_before": r["rank_before"], "rank_after": r["rank_after"]} for r in outliers],
            "top": [{"alert_id": r["alert_id"], "signature": signatures.get(r["alert_id"]), "rank_before": r["rank_before"],
                     "rank_after": r["rank_after"], "change": r["rank_before"] - r["rank_after"]} for r in top],
            "signal": signal}


@router.get("/before-after/export.csv")
def before_after_csv(_lead: User = Depends(require_roles(*LEAD)), db: Session = Depends(get_db)) -> Response:
    events = _activations(db)
    if not events:
        raise ApiError(404, "not_found", "No activation to export.")
    rows, _ = _change_rows(db, events[-1][0])
    buffer = io.StringIO()
    w = csv.writer(buffer)
    w.writerow(["alert_id", "score_before", "score_after", "change", "rank_before", "rank_after"])
    for r in sorted(rows, key=lambda r: r["rank_after"]):
        w.writerow([r["alert_id"], r["before"], r["after"], r["delta"], r["rank_before"], r["rank_after"]])
    return Response(buffer.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": 'attachment; filename="ranking-changes.csv"'})


# ---------------------------------------------------------------- Analyst View (wireframe 46, C-AN-01)

@router.get("/analysts")
def analyst_view(source: str = Query("all", pattern="^(all|simulated|real)$"), start: str | None = Query(None, alias="from"),
                 end: str | None = Query(None, alias="to"), _lead: User = Depends(require_roles(*LEAD)),
                 db: Session = Depends(get_db)) -> dict:
    """The same four counts as Overview (alert timestamps in the range) and review activity by save time (C-AN-01)."""
    first_day, last_day = _day(start, "from"), _day(end, "to")
    if first_day and last_day and first_day > last_day:
        raise ApiError(400, "invalid_input", "The start date must be before the end date.")
    in_range = alerts_in_days(db, first_day, last_day)
    records = closed_round_records(db)

    def of_source(r: Feedback) -> bool:
        return source == "all" or r.simulated == (source == "simulated")

    def saved_in_range(r: Feedback) -> bool:
        day = r.created_at.date()
        return (first_day is None or day >= first_day) and (last_day is None or day <= last_day)
    shares: Counter = Counter()
    per_analyst: dict[str, Counter] = defaultdict(Counter)
    conflicts_by_day: Counter = Counter()
    waiting = []
    activity = 0
    rounds = {r.id: r.label for r in db.scalars(select(ReviewRound))}
    for alert_id, items in records.items():
        chosen = [r for r in items if of_source(r)]
        if chosen and (in_range is None or alert_id in in_range):
            shares[outcome(chosen)["label"]] += 1
        mine = [r for r in chosen if saved_in_range(r)]
        if not mine:
            continue
        activity += len(mine)
        for r in mine:
            per_analyst[r.analyst_username][r.classification] += 1
        was = False
        for i in range(len(mine)):
            now = outcome(mine[: i + 1])["conflicting"]
            if now and not was:
                conflicts_by_day[mine[i].created_at.date().isoformat()] += 1
                if outcome(mine)["conflicting"]:
                    waiting.append({"alert_id": alert_id, "since": iso(mine[i].created_at),
                                    "days": (utcnow() - mine[i].created_at).days,
                                    "round": rounds.get(mine[i].round_id, "Live")})
            was = now
    total_alerts = (db.scalar(select(func.count()).select_from(Alert)) or 0) if in_range is None else len(in_range)
    conflicting = shares.pop("Conflicting", 0)
    shares["Needs Investigation"] += conflicting
    classified = sum(shares.values())
    days = sorted(conflicts_by_day)
    series = []
    if days:
        d, last = min(days), max(days)
        while d <= last:
            series.append({"day": d, "count": conflicts_by_day.get(d, 0)})
            d = (date.fromisoformat(d) + timedelta(days=1)).isoformat()
    counts = [s["count"] for s in series]
    threshold = None
    if counts:
        med = statistics.median(counts)
        mad = max(1.0, statistics.median(abs(c - med) for c in counts))
        threshold = round(med + 3 * mad, 2)
    last_resolved = None
    for alert_id, items in records.items():
        adj = [r for r in items if r.record_type == "Adjudication"]
        if adj and (last_resolved is None or adj[-1].created_at > last_resolved["time_raw"]):
            last_resolved = {"alert_id": alert_id, "by": adj[-1].analyst_username, "time": iso(adj[-1].created_at), "time_raw": adj[-1].created_at}
    if last_resolved:
        last_resolved.pop("time_raw")
    open_rounds = [r.label for r in db.scalars(select(ReviewRound).where(ReviewRound.status == "Open"))]
    return {"source": source, "open_rounds": open_rounds, "total_alerts": total_alerts, "range_set": in_range is not None,
            "conflicting": conflicting, "decisions": activity,
            "share": [{"label": k, "count": shares.get(k, 0)} for k in ("Confirmed Threat", "False Positive", "Needs Investigation")]
            + [{"label": "Unclassified", "count": max(0, total_alerts - classified)}],
            "per_analyst": [{"analyst": a, **{k: c.get(k, 0) for k in ("Confirmed Threat", "False Positive", "Needs Investigation")}}
                            for a, c in sorted(per_analyst.items(), key=lambda kv: -sum(kv[1].values()))],
            "conflicts_per_day": series, "threshold": threshold,
            "waiting": sorted(waiting, key=lambda w: w["since"]), "last_resolved": last_resolved}


# ---------------------------------------------------------------- Heatmap (wireframe 47, C-AN-03)

@router.get("/heatmap")
def heatmap(checkpoint: int | None = None, signature_id: int | None = None, zone: str | None = None,
            default_cell: bool = False, _lead: User = Depends(require_roles(*LEAD)), db: Session = Depends(get_db)) -> dict:
    cps = list(db.scalars(select(Checkpoint).order_by(Checkpoint.id.desc())))
    if not cps:
        return {"checkpoint": None, "message": "No checkpoint yet. The heatmap uses the eligible labels of a checkpoint snapshot."}
    cp = next((c for c in cps if c.id == checkpoint), cps[0])
    model_of = {m.checkpoint_id: m.version for m in db.scalars(select(ModelVersion).where(ModelVersion.version.is_not(None)))}
    # Each alert at most once: its latest eligible label in the snapshot (B-RP-03).
    latest_label: dict[int, CheckpointLabel] = {}
    for l in db.scalars(select(CheckpointLabel).where(CheckpointLabel.checkpoint_id == cp.id).order_by(CheckpointLabel.id)):
        latest_label[l.alert_id] = l
    labels = list(latest_label.values())
    alerts = {a.id: a for a in db.scalars(select(Alert).where(Alert.id.in_([l.alert_id for l in labels] or [0])))}
    cells: dict[tuple, Counter] = defaultdict(Counter)
    for l in labels:
        a = alerts[l.alert_id]
        cells[(a.signature_id, a.src_zone)][l.label] += 1
    # Rows: the top 20 signatures by number of alerts imported by the checkpoint cutoff (C-AN-03).
    sig_counts = Counter()
    sig_names = {}
    for sid, name, n in db.execute(select(Alert.signature_id, Alert.signature, func.count(Alert.id))
                                   .join(ImportBatch, Alert.import_id == ImportBatch.id)
                                   .where(ImportBatch.imported_at <= cp.cutoff)
                                   .group_by(Alert.signature_id, Alert.signature)):
        sig_counts[sid] += n
        sig_names.setdefault(sid, name)
    for a in alerts.values():
        sig_names.setdefault(a.signature_id, a.signature)
    # Columns: every zone of the zone map, then External and Unknown, so empty zones show as "—".
    named = {z for _, z in zone_map(db).ranges} | {z for _, z in cells}
    zones = sorted(named - {"External", "Unknown"}) + ["External", "Unknown"]
    rows = [sid for sid, _ in sorted(sig_counts.items(), key=lambda kv: (-kv[1], kv[0]))[:20]]
    minimum = 10

    def cell(sid, z):
        c = cells.get((sid, z))
        if not c:
            return None
        n = c["Confirmed Threat"] + c["False Positive"]
        return {"labels": n, "fp": c["False Positive"], "fp_rate": round(c["False Positive"] / n, 4) if n >= minimum else None}
    grid = [{"signature_id": sid, "signature": sig_names[sid], "alerts": sig_counts[sid],
             "cells": {z: cell(sid, z) for z in zones}} for sid in rows]
    hot = sorted(((sid, z, cell(sid, z)) for sid, z in cells if cell(sid, z) and cell(sid, z)["fp_rate"] is not None),
                 key=lambda t: -t[2]["fp_rate"])[:3]
    details = None
    if default_cell and signature_id is None and hot:  # open the top hot spot first (wireframe 47)
        signature_id, zone = hot[0][0], hot[0][1]
    if signature_id is not None and zone:
        ids = [a.id for a in db.scalars(select(Alert).where(Alert.signature_id == signature_id, Alert.src_zone == zone))]
        records = {aid: [r for r in items if r.created_at < cp.cutoff] for aid, items in closed_round_records(db, ids).items()}
        groups = Counter(outcome(items)["label"] for items in records.values() if items)
        by_round: dict[str, Counter] = defaultdict(Counter)
        rounds = {r.id: r.label for r in db.scalars(select(ReviewRound))}
        feedback = {f.id: f for f in db.scalars(select(Feedback).where(Feedback.id.in_([l.feedback_id for l in labels] or [0])))}
        for l in labels:
            a = alerts[l.alert_id]
            if a.signature_id == signature_id and a.src_zone == zone:
                f = feedback.get(l.feedback_id)
                by_round[rounds.get(f.round_id, "Live") if f else "Live"][l.label] += 1
        c = cell(signature_id, zone)
        details = {"signature_id": signature_id, "signature": sig_names.get(signature_id), "zone": zone, "cell": c,
                   "by_round": [{"round": k, "fp_rate": round(v["False Positive"] / (v["False Positive"] + v["Confirmed Threat"]), 4),
                                 "labels": v["False Positive"] + v["Confirmed Threat"]} for k, v in sorted(by_round.items())],
                   "groups": {"resolved": groups.get("Confirmed Threat", 0) + groups.get("False Positive", 0),
                              "needs_investigation": groups.get("Needs Investigation", 0), "conflicting": groups.get("Conflicting", 0)}}
    return {"checkpoint": {"id": cp.id, "version": cp.version, "cutoff": iso(cp.cutoff)},
            "checkpoints": [{"id": c.id, "version": c.version, "cutoff": iso(c.cutoff),
                             "model": model_of.get(c.id)} for c in cps],
            "zones": zones, "rows": grid, "minimum": minimum,
            "hot": [{"signature": sig_names[s], "signature_id": s, "zone": z, "fp_rate": c["fp_rate"]} for s, z, c in hot],
            "details": details}
