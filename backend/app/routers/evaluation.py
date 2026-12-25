"""Evaluation for the Senior Analyst / SOC Lead (C-EV-01 to C-EV-03, PUM 4.10, wireframes 49–51).

A batch is ranked three ways (original severity, S_base, S_final under a validated model, overrides ignored, ties newest
first) and only alerts matched to ground-truth labels are scored. Ground truth is uploaded as a CSV, kept apart from
analyst feedback and never used for training (B-RP-02). B0 is refused, a batch inside the model's training snapshot is
refused, and B5 runs only after the configuration freeze (C-SC-02)."""
from __future__ import annotations

import csv
import hashlib
import io
import json
import math
import random
from collections import Counter, defaultdict

from fastapi import APIRouter, Depends, File, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db, iso
from ..deps import LEAD, audit, require_roles
from ..errors import ApiError
from ..learning import active_model, final_score, load_verified
from ..models import (Alert, CheckpointLabel, EvaluationRun, GroundTruth, GroundTruthFile, ModelVersion, User)
from ..reviews import outcome
from .reports import closed_round_records
from .weights import config_frozen

router = APIRouter(prefix="/api/evaluation", tags=["evaluation"])
TOP = 20
CONDITIONS = (("severity", "Original severity"), ("baseline", "Baseline score"), ("adaptive", "Adaptive priority"))


def _labels(db: Session) -> tuple[GroundTruthFile | None, dict[int, str]]:
    latest = db.scalar(select(GroundTruthFile).order_by(GroundTruthFile.id.desc()).limit(1))
    if latest is None:
        return None, {}
    return latest, {g.alert_id: g.label for g in db.scalars(select(GroundTruth).where(GroundTruth.file_id == latest.id))}


def _norm(value) -> str:
    return "" if value is None else str(value).strip()


@router.post("/ground-truth", status_code=201)
async def upload_ground_truth(file: UploadFile = File(...), lead: User = Depends(require_roles(*LEAD)),
                              db: Session = Depends(get_db)) -> dict:
    """CSV columns: label (malicious/benign) and either flow_id or src_ip, src_port, dest_ip, dest_port.
    A flow ID match comes first; otherwise the 5-tuple without protocol. An alert that matches rows with different
    labels is ambiguous and left unscored."""
    content = await file.read()
    if not content.strip():
        raise ApiError(400, "empty_file", "The ground-truth file is empty.")
    try:
        reader = csv.DictReader(io.StringIO(content.decode("utf-8-sig")))
        rows = list(reader)
    except (UnicodeDecodeError, csv.Error):
        raise ApiError(400, "unreadable_file", "The ground-truth file must be a UTF-8 CSV.") from None
    fields = {f.strip().lower() for f in (reader.fieldnames or [])}
    if "label" not in fields or not ("flow_id" in fields or {"src_ip", "dest_ip"} <= fields):
        raise ApiError(400, "missing_columns", "Columns needed: label, and flow_id or src_ip, src_port, dest_ip, dest_port.")
    by_flow, by_tuple = defaultdict(set), defaultdict(set)
    bad = 0
    for row in rows:
        row = {k.strip().lower(): v for k, v in row.items() if k}
        label = _norm(row.get("label")).lower()
        label = {"malicious": "malicious", "attack": "malicious", "1": "malicious",
                 "benign": "benign", "normal": "benign", "0": "benign"}.get(label)
        if label is None:
            bad += 1
            continue
        if _norm(row.get("flow_id")):
            by_flow[_norm(row.get("flow_id"))].add(label)
        if _norm(row.get("src_ip")):
            by_tuple[(_norm(row.get("src_ip")), _norm(row.get("src_port")), _norm(row.get("dest_ip")), _norm(row.get("dest_port")))].add(label)
    found, ambiguous = [], 0
    for alert in db.scalars(select(Alert)):
        labels, how = None, None
        if alert.flow_id and alert.flow_id in by_flow:
            labels, how = by_flow[alert.flow_id], "flow_id"
        else:
            key = (alert.src_ip, _norm(alert.src_port), alert.dest_ip, _norm(alert.dest_port))
            if key in by_tuple:
                labels, how = by_tuple[key], "five_tuple"
        if not labels:
            continue
        if len(labels) > 1:
            ambiguous += 1
            continue
        found.append((alert.id, next(iter(labels)), how))
    matched = len(found)
    record = GroundTruthFile(file_name=(file.filename or "ground-truth.csv")[:255], sha256=hashlib.sha256(content).hexdigest(),
                             rows=len(rows), matched=matched, ambiguous=ambiguous, uploaded_by=lead.username)
    db.add(record)
    db.flush()
    db.add_all([GroundTruth(file_id=record.id, alert_id=a, label=label, matched_by=how) for a, label, how in found])
    audit(db, "Ground truth loaded", user=lead, target=record.file_name,
          detail=f"{len(rows)} rows · {matched} alerts matched · {ambiguous} ambiguous · {bad} rows without a valid label")
    db.commit()
    return {"id": record.id, "file_name": record.file_name, "rows": len(rows), "matched": matched,
            "ambiguous": ambiguous, "invalid_rows": bad}


def _refusal(db: Session, batch: str, run: ModelVersion | None) -> str | None:
    limits = settings.params["imports"]
    if batch not in limits["batches"]:
        return f"Batch must be one of {', '.join(limits['batches'])}."
    if batch == "B0":
        return "B0 is the pilot round used to calibrate reviewers, so its results are not independent and it is not evaluated."  # C-EV-01
    if batch == limits["holdout_batch"] and not config_frozen():
        return f"{batch} is the holdout: it can be evaluated only after the configuration freeze."  # C-SC-02
    if run is not None:
        trained_on = db.scalar(select(func.count()).select_from(CheckpointLabel).join(Alert, Alert.id == CheckpointLabel.alert_id)
                               .where(CheckpointLabel.checkpoint_id == run.checkpoint_id, Alert.batch_label == batch))
        if trained_on:
            return f"{run.version} was trained on {trained_on} labels from {batch}, so it cannot be evaluated on that batch."
    return None


def _order(alerts: list[Alert], key) -> list[Alert]:
    newest = sorted(alerts, key=lambda a: (a.event_time, a.id), reverse=True)  # same tie-break for every condition
    return sorted(newest, key=key)


def _metrics(order: list[Alert], truth: dict[int, str]) -> dict:
    malicious = sum(1 for a in order if truth[a.id] == "malicious")
    if not order:
        return {"precision20": None, "effort90": None, "reason": "No matched alerts in this batch."}
    top = order[:TOP]
    hits = sum(1 for a in top if truth[a.id] == "malicious")
    out = {"precision20": round(hits / min(TOP, len(order)), 4), "top20_malicious": hits,
           "top20_benign": len(top) - hits, "malicious": malicious}
    if malicious == 0:
        out.update({"effort90": None, "reason": "No matched malicious alerts, so recall cannot be computed."})
        out["curve"] = []
        return out
    need, found, effort, curve = math.ceil(0.9 * malicious), 0, None, [[0, 0.0]]
    for i, a in enumerate(order, 1):
        found += truth[a.id] == "malicious"
        curve.append([i, round(found / malicious, 4)])
        if effort is None and found >= need:
            effort = i
    out.update({"effort90": effort, "effort90_share": round(effort / len(order), 4), "curve": curve})
    return out


def _bootstrap(order_ids: list[int], truth: dict[int, str], rounds: int = 200) -> list[float] | None:
    """5–95% interval of Precision@20 when the matched alerts are resampled (learning-curve band, wireframe 51)."""
    if len(order_ids) < 5:
        return None
    rng = random.Random(42)
    rank = {a: i for i, a in enumerate(order_ids)}
    values = []
    for _ in range(rounds):
        sample = sorted((rng.choice(order_ids) for _ in order_ids), key=lambda a: rank[a])[:TOP]
        values.append(sum(truth[a] == "malicious" for a in sample) / min(TOP, len(sample)))
    values.sort()
    return [round(values[int(0.05 * rounds)], 4), round(values[int(0.95 * rounds) - 1], 4)]


class RunIn(BaseModel):
    batch: str
    model: str | None = None  # a validated version; default: the active model


@router.post("/runs", status_code=201)
def run_evaluation(body: RunIn, lead: User = Depends(require_roles(*LEAD)), db: Session = Depends(get_db)) -> dict:
    gt_file, truth_all = _labels(db)
    if gt_file is None:
        raise ApiError(409, "no_ground_truth", "Load a ground-truth file first. Evaluation never uses analyst decisions as truth.")
    run = (db.scalar(select(ModelVersion).where(ModelVersion.version == body.model)) if body.model else active_model(db))
    if body.model and (run is None or run.status != "Validated"):
        raise ApiError(400, "invalid_model", "Choose a validated model version.")
    batch = body.batch.strip().upper()
    refusal = _refusal(db, batch, run)
    if refusal:
        audit(db, "Evaluation refused", user=lead, target=batch, detail=refusal)
        db.commit()
        raise ApiError(409, "evaluation_refused", refusal)
    alerts = list(db.scalars(select(Alert).where(Alert.batch_label == batch)))
    if not alerts:
        raise ApiError(409, "empty_batch", f"No alerts have been imported into {batch}.")
    matched = [a for a in alerts if a.id in truth_all]
    truth = {a.id: truth_all[a.id] for a in matched}
    artifact = load_verified(run) if run else None
    scores = {a.id: final_score(a, artifact) if artifact else None for a in matched}
    adaptive = {a.id: (scores[a.id]["s_final"] if scores[a.id] else a.s_base) for a in matched}
    orders = {"severity": _order(matched, lambda a: a.severity), "baseline": _order(matched, lambda a: -a.s_base),
              "adaptive": _order(matched, lambda a: -adaptive[a.id])}
    rank = {c: {a.id: i + 1 for i, a in enumerate(o)} for c, o in orders.items()}
    metrics = {c: _metrics(o, truth) for c, o in orders.items()}
    base_top = {a.id for a in orders["baseline"][:TOP]}
    adapt_top = {a.id for a in orders["adaptive"][:TOP]}
    by_id = {a.id: a for a in matched}

    def row(aid: int) -> dict:
        a = by_id[aid]
        return {"alert_id": aid, "signature": a.signature, "severity": a.severity, "rank_baseline": rank["baseline"][aid],
                "rank_adaptive": rank["adaptive"][aid], "loss": rank["adaptive"][aid] - rank["baseline"][aid],
                "label": truth[aid]}
    loss = sorted((row(a) for a in base_top - adapt_top if truth[a] == "malicious"), key=lambda r: -r["loss"])
    gain = sorted((row(a) for a in adapt_top - base_top if truth[a] == "malicious"), key=lambda r: r["loss"])
    other = sorted((row(a.id) for a in matched if truth[a.id] == "malicious" and a.id not in base_top
                    and rank["adaptive"][a.id] - rank["baseline"][a.id] >= 20), key=lambda r: -r["loss"])
    sev1_demotions = sum(1 for a in matched if a.severity == 1 and adaptive[a.id] < a.s_base)
    low_support = sum(1 for s in scores.values() if s and s["low_support"])
    # model errors: against ground truth, and agreement with the analysts' labels for the same alerts
    errors = None
    if artifact:
        mal = [a for a in matched if truth[a.id] == "malicious"]
        ben = [a for a in matched if truth[a.id] == "benign"]
        miss = sum(1 for a in mal if scores[a.id]["p"] < 0.5)
        false_alarm = sum(1 for a in ben if scores[a.id]["p"] >= 0.5)
        analyst = {i: outcome(r)["label"] for i, r in closed_round_records(db, [a.id for a in matched]).items()}
        ct = [i for i, l in analyst.items() if l == "Confirmed Threat"]
        fp = [i for i, l in analyst.items() if l == "False Positive"]
        errors = {"malicious_predicted_benign": [miss, len(mal)], "benign_predicted_malicious": [false_alarm, len(ben)],
                  "ct_agreement": [sum(1 for i in ct if scores[i]["p"] >= 0.5), len(ct)] if ct else None,
                  "fp_agreement": [sum(1 for i in fp if scores[i]["p"] < 0.5), len(fp)] if fp else None,
                  "analyst_labels": "N/A: this batch has no analyst labels" if not (ct or fp) else None}
    results = {
        "alerts": len(alerts), "matched": len(matched), "unmatched": len(alerts) - len(matched),
        "malicious": sum(1 for v in truth.values() if v == "malicious"),
        "match_rate": round(len(matched) / len(alerts), 4), "metrics": metrics,
        "bootstrap": _bootstrap([a.id for a in orders["adaptive"]], truth), "top20_loss": loss, "top20_gain": gain,
        "other_demotions": other, "severity1_demotions": sev1_demotions,
        "fallback": {"baseline": len(matched) if artifact is None else 0, "low_support": low_support},
        "errors": errors, "scatter": [[rank["baseline"][a.id], rank["adaptive"][a.id], truth[a.id] == "malicious",
                                       a.id in {r["alert_id"] for r in loss}] for a in matched],
        "ground_truth": {"file": gt_file.file_name, "sha256": gt_file.sha256},
        "params_version": str(settings.params.get("version")), "frozen": config_frozen(),
    }
    weights = sorted({a.weights_version for a in alerts})
    record = EvaluationRun(batch=batch, model_version=run.version if run else None, weights_version="/".join(weights),
                           ground_truth_file=gt_file.id, results=json.dumps(results), created_by=lead.username)
    db.add(record)
    db.flush()
    audit(db, "Evaluation run", user=lead, target=f"Run #{record.id}",
          detail=f"{batch} · {run.version if run else 'baseline'} · {len(matched)} matched · P@20 adaptive {metrics['adaptive']['precision20']}")
    db.commit()
    return run_row(record)


def run_row(r: EvaluationRun, full: bool = True) -> dict:
    results = json.loads(r.results)
    row = {"id": r.id, "batch": r.batch, "model_version": r.model_version, "weights_version": r.weights_version,
           "created_by": r.created_by, "created_at": iso(r.created_at),
           "precision20": {c: results["metrics"][c]["precision20"] for c, _ in CONDITIONS}, "matched": results["matched"]}
    if full:
        row["results"] = results
    return row


@router.get("")
def overview(_lead: User = Depends(require_roles(*LEAD)), db: Session = Depends(get_db)) -> dict:
    gt_file, truth = _labels(db)
    models = list(db.scalars(select(ModelVersion).where(ModelVersion.status == "Validated").order_by(ModelVersion.id)))
    current = active_model(db)
    counts = dict(db.execute(select(Alert.batch_label, func.count()).group_by(Alert.batch_label)).all())
    matched = Counter(dict(db.execute(select(Alert.batch_label, func.count()).join(GroundTruth, GroundTruth.alert_id == Alert.id)
                                      .where(GroundTruth.file_id == gt_file.id).group_by(Alert.batch_label)).all())) if gt_file else Counter()
    batches = [{"batch": b, "alerts": counts.get(b, 0), "matched": matched.get(b, 0),
                "refusal": _refusal(db, b, current) if counts.get(b) else "No alerts imported."}
               for b in settings.params["imports"]["batches"]]
    runs = list(db.scalars(select(EvaluationRun).order_by(EvaluationRun.id.desc()).limit(50)))
    return {"ground_truth": {"file_name": gt_file.file_name, "rows": gt_file.rows, "matched": gt_file.matched,
                             "ambiguous": gt_file.ambiguous, "uploaded_by": gt_file.uploaded_by,
                             "created_at": iso(gt_file.created_at)} if gt_file else None,
            "batches": batches, "models": [m.version for m in models], "active": current.version if current else None,
            "frozen": config_frozen(), "runs": [run_row(r, full=False) for r in runs]}


@router.get("/runs/{run_id}")
def run_details(run_id: int, _lead: User = Depends(require_roles(*LEAD)), db: Session = Depends(get_db)) -> dict:
    r = db.get(EvaluationRun, run_id)
    if r is None:
        raise ApiError(404, "not_found", "No such evaluation run.")
    return run_row(r)


@router.get("/runs/{run_id}/export.csv")
def export_run(run_id: int, _lead: User = Depends(require_roles(*LEAD)), db: Session = Depends(get_db)) -> Response:
    r = db.get(EvaluationRun, run_id)
    if r is None:
        raise ApiError(404, "not_found", "No such evaluation run.")
    res = json.loads(r.results)
    buffer = io.StringIO()
    w = csv.writer(buffer)
    w.writerow(["run", "batch", "model_version", "weights_version", "ground_truth_file", "params_version", "match_rate",
                "condition", "precision_at_20", "effort_to_90_recall", "label_source", "reason"])
    for key, name in CONDITIONS:
        m = res["metrics"][key]
        w.writerow([r.id, r.batch, r.model_version or "baseline", r.weights_version, res["ground_truth"]["file"],
                    res["params_version"], res["match_rate"], name, m["precision20"] if m["precision20"] is not None else "N/A",
                    m.get("effort90") if m.get("effort90") is not None else "N/A", "ground truth (independent of analyst feedback)", m.get("reason", "")])
    return Response(buffer.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="evaluation-run-{r.id}.csv"'})


@router.get("/learning-curve")
def learning_curve(_lead: User = Depends(require_roles(*LEAD)), db: Session = Depends(get_db)) -> dict:
    """C-EV-03: the latest run of each validated version on the holdout batch, run after the freeze."""
    holdout = settings.params["imports"]["holdout_batch"]
    latest: dict[str, EvaluationRun] = {}
    for r in db.scalars(select(EvaluationRun).where(EvaluationRun.batch == holdout).order_by(EvaluationRun.id)):
        if r.model_version:
            latest[r.model_version] = r
    points = []
    for version, r in sorted(latest.items(), key=lambda kv: int(kv[0][1:]) if kv[0][1:].isdigit() else 0):
        res = json.loads(r.results)
        points.append({"version": version, "run": r.id, "adaptive": res["metrics"]["adaptive"]["precision20"],
                       "baseline": res["metrics"]["baseline"]["precision20"], "severity": res["metrics"]["severity"]["precision20"],
                       "band": res.get("bootstrap")})
    validated = db.scalar(select(func.count()).select_from(ModelVersion).where(ModelVersion.status == "Validated")) or 0
    return {"batch": holdout, "frozen": config_frozen(), "points": points, "incomplete": len(points) < 4,
            "validated_versions": validated,
            "note": "At least two versions are needed to show a trend." if len(points) == 1 else None}

