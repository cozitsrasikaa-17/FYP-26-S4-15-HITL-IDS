"""Scope C learning core: eligible labels (B-RP-02), checkpoints (B-RP-03), the shallow decision tree with
its validation gate (C-LN-01/02), bounded scoring (C-RP-01/02), activation, restore and fallback (C-LN-03).

The trained tree is saved as plain JSON (split rules and leaf counts), never as a pickle, and its SHA-256
is checked before every use (NFR-SEC-14). Scoring walks the stored tree, so the decision path shown in
Why This Priority? is exactly the path that produced the score."""
from __future__ import annotations

import hashlib
import json
import math
from collections import Counter, defaultdict

from sqlalchemy import select
from sqlalchemy.orm import Session

from .config import settings
from .db import iso, utcnow
from .errors import ApiError
from .flags import excluded_feedback_ids
from .models import (Alert, Checkpoint, CheckpointLabel, Feedback, ModelArtifact, ModelVersion, PriorityRecord, ReviewRound,
                     SystemState, User)
from .reviews import RESOLVED, outcome

EXCLUDED_BATCHES = ("B0", "B5")  # pilot and final holdout never train (B-RP-02)
NO_MODEL = "No validated model yet"
P = lambda: settings.params["learning"]  # noqa: E731


# ------------------------------------------------------------------ eligibility and checkpoints

def eligible_labels(db: Session, cutoff) -> tuple[list[tuple[int, str, int]], dict]:
    """(alert_id, label, deciding feedback id) for every eligible alert, plus excluded counts by reason.
    Each analyst's latest revision before the cutoff counts once; Needs Investigation never labels; a resolved
    decision beats another analyst's Needs Investigation; Confirmed Threat against False Positive is excluded
    until adjudicated; B0 and B5 never train; decisions in a round that is still open are left out."""
    rows = db.execute(
        select(Feedback, Alert.batch_label, ReviewRound.status)
        .join(Alert, Feedback.alert_id == Alert.id)
        .outerjoin(ReviewRound, Feedback.round_id == ReviewRound.id)
        .where(Feedback.created_at < cutoff)
        .order_by(Feedback.created_at, Feedback.id)).all()
    by_alert: dict[int, list[Feedback]] = defaultdict(list)
    excluded: Counter = Counter()
    excluded_batch_alerts: dict[str, set[int]] = defaultdict(set)
    flagged = excluded_feedback_ids(db)  # NFR-SEC-13: left out until a Senior Analyst clears the flag
    for record, batch, round_status in rows:
        if record.id in flagged:
            excluded["flagged"] += 1
        elif batch is None:  # alerts imported before a batch was required never train (URS 6.11.4)
            excluded_batch_alerts["none"].add(record.alert_id)
        elif batch in EXCLUDED_BATCHES:
            excluded_batch_alerts[batch].add(record.alert_id)
        elif round_status == "Open":
            excluded["open_round_decisions"] += 1
        else:
            by_alert[record.alert_id].append(record)
    for batch, alert_ids in excluded_batch_alerts.items():
        excluded[f"batch_{batch}"] = len(alert_ids)
    labels = []
    for alert_id, records in by_alert.items():
        state = outcome(records)
        if state["label"] in RESOLVED:
            labels.append((alert_id, state["label"], state["record"].id))
        elif state["label"] == "Conflicting":
            excluded["conflicting"] += 1
        else:
            excluded["needs_investigation"] += 1
    return sorted(labels), {k: v for k, v in excluded.items() if v}


def create_checkpoint(db: Session, user: User) -> Checkpoint:
    cutoff = utcnow()
    labels, excluded = eligible_labels(db, cutoff)
    count = len(list(db.scalars(select(Checkpoint.id)))) + 1
    checkpoint = Checkpoint(version=f"C{count}", cutoff=cutoff, created_by=user.id, labels=len(labels),
                            confirmed_threat=sum(1 for _, label, _ in labels if label == "Confirmed Threat"),
                            false_positive=sum(1 for _, label, _ in labels if label == "False Positive"),
                            excluded=json.dumps(excluded))
    db.add(checkpoint)
    db.flush()
    db.add_all([CheckpointLabel(checkpoint_id=checkpoint.id, alert_id=a, label=label, feedback_id=f) for a, label, f in labels])
    return checkpoint


# ------------------------------------------------------------------ features (C-LN-01: eight inputs)

PORT_GROUPS = {20: "ftp", 21: "ftp", 22: "ssh", 23: "telnet", 25: "mail", 53: "dns", 80: "web", 443: "web", 8080: "web",
               8443: "web", 139: "smb", 445: "smb", 1433: "database", 3306: "database", 5432: "database", 3389: "remote"}


def port_group(port: int | None) -> str:
    if port is None:
        return "none"
    if port in PORT_GROUPS:
        return PORT_GROUPS[port]
    if 5900 <= port <= 5920:
        return "remote"
    return "system" if port < 1024 else "high"


def raw_features(alert: Alert) -> dict:
    return {"severity": alert.severity, "category": alert.category, "signature_id": str(alert.signature_id),
            "src_zone": alert.src_zone, "dest_zone": alert.dest_zone, "dest_port_group": port_group(alert.dest_port),
            "protocol": alert.protocol, "recurrence": alert.recurrence_count}


CATEGORICAL = ("category", "signature_id", "src_zone", "dest_zone", "dest_port_group", "protocol")
NUMERIC = ("severity", "recurrence")


def fit_encoder(rows: list[dict]) -> dict:
    """Vocabularies come from the training partition only (C04-FR02)."""
    vocab = {name: sorted({r[name] for r in rows}) for name in CATEGORICAL}
    top = [sid for sid, _ in Counter(r["signature_id"] for r in rows).most_common(P()["top_signatures"])]
    vocab["signature_id"] = sorted(top) + ["other"]
    columns = list(NUMERIC) + [f"{name}={value}" for name in CATEGORICAL for value in vocab[name]]
    return {"vocab": vocab, "columns": columns}


def encode(row: dict, encoder: dict) -> list[float]:
    vocab = encoder["vocab"]
    values = [float(row[name]) for name in NUMERIC]
    for name in CATEGORICAL:
        value = row[name]
        if name == "signature_id" and value not in vocab[name]:
            value = "other"
        values.extend(1.0 if value == v else 0.0 for v in vocab[name])
    return values


# ------------------------------------------------------------------ training and the validation gate

def train(db: Session, checkpoint: Checkpoint, user: User) -> ModelVersion:
    p = P()
    params = {"max_depth": p["max_depth"], "min_samples_leaf": p["min_samples_leaf"], "class_weight": "balanced",
              "random_state": p["random_state"], "validation_share": p["validation_share"], "top_signatures": p["top_signatures"]}
    labels = list(db.scalars(select(CheckpointLabel).where(CheckpointLabel.checkpoint_id == checkpoint.id)))
    alerts = {a.id: a for a in db.scalars(select(Alert).where(Alert.id.in_([l.alert_id for l in labels] or [-1])))}
    run = ModelVersion(checkpoint_id=checkpoint.id, status="Not trained", created_by=user.id, parameters=json.dumps(params))
    db.add(run)

    classes = Counter(l.label for l in labels)
    if len(labels) < p["min_labels"] or len(classes) < 2:
        run.reason = (f"Checkpoint {checkpoint.version} has {len(labels)} eligible labels "
                      f"({classes['Confirmed Threat']} Confirmed Threat, {classes['False Positive']} False Positive). "
                      f"Training needs at least {p['min_labels']} with both classes. The current model stays in use.")  # P-01
        db.flush()
        return run

    # Chronological split before anything is fitted: the latest 20% by alert event time validate (P-02).
    ordered = sorted(labels, key=lambda l: (alerts[l.alert_id].event_time, l.alert_id))
    n_val = max(1, math.ceil(len(ordered) * p["validation_share"]))
    train_part, val_part = ordered[:-n_val], ordered[-n_val:]
    if len({l.label for l in train_part}) < 2:
        run.reason = "The training partition holds only one class, so nothing was trained. The current model stays in use."
        db.flush()
        return run

    from sklearn.metrics import balanced_accuracy_score, recall_score  # imported only when training
    from sklearn.tree import DecisionTreeClassifier

    train_rows = [raw_features(alerts[l.alert_id]) for l in train_part]
    encoder = fit_encoder(train_rows)
    x_train = [encode(r, encoder) for r in train_rows]
    y_train = [1 if l.label == "Confirmed Threat" else 0 for l in train_part]
    tree = DecisionTreeClassifier(max_depth=p["max_depth"], min_samples_leaf=p["min_samples_leaf"],
                                  class_weight="balanced", random_state=p["random_state"]).fit(x_train, y_train)

    artifact = export_tree(tree, encoder)
    x_val = [encode(raw_features(alerts[l.alert_id]), encoder) for l in val_part]
    y_val = [1 if l.label == "Confirmed Threat" else 0 for l in val_part]
    predicted = [1 if walk(artifact, x)["p"] >= 0.5 else 0 for x in x_val]
    val_classes = Counter(y_val)
    importances = sorted(zip(encoder["columns"], tree.feature_importances_), key=lambda kv: -kv[1])
    metrics = {
        "train": {"labels": len(train_part), "confirmed_threat": sum(y_train), "false_positive": len(y_train) - sum(y_train)},
        "validation": {"labels": len(val_part), "confirmed_threat": val_classes[1], "false_positive": val_classes[0]},
        "predicted": {"confirmed_threat": sum(predicted), "false_positive": len(predicted) - sum(predicted)},
        # Validation confusion matrix: rows = actual, columns = predicted (wireframe 33).
        "confusion": {"ct_ct": sum(1 for y, p in zip(y_val, predicted) if y == 1 and p == 1),
                      "ct_fp": sum(1 for y, p in zip(y_val, predicted) if y == 1 and p == 0),
                      "fp_ct": sum(1 for y, p in zip(y_val, predicted) if y == 0 and p == 1),
                      "fp_fp": sum(1 for y, p in zip(y_val, predicted) if y == 0 and p == 0)},
        "depth": int(tree.get_depth()),
        "feature_importances": [{"feature": f, "importance": round(float(v), 4)} for f, v in importances if v > 0],
        "leaves": sum(1 for node in artifact["tree"]["left"] if node == -1),
    }
    if min(val_classes[1], val_classes[0]) >= 1:
        metrics["balanced_accuracy"] = round(float(balanced_accuracy_score(y_val, predicted)), 4)
        metrics["recall_confirmed_threat"] = round(float(recall_score(y_val, predicted, pos_label=1, zero_division=0)), 4)
        metrics["recall_false_positive"] = round(float(recall_score(y_val, predicted, pos_label=0, zero_division=0)), 4)

    if min(val_classes[1], val_classes[0]) < p["min_validation_per_class"]:
        run.status = "Not validated – insufficient data"
        run.reason = f"The validation set needs at least {p['min_validation_per_class']} labels of each class."  # P-09
    elif metrics["balanced_accuracy"] >= p["min_balanced_accuracy"] and len(set(predicted)) == 2:
        run.status = "Validated"
    else:
        run.status = "Failed validation"
        run.reason = (f"Balanced accuracy {metrics.get('balanced_accuracy')} (needs ≥ {p['min_balanced_accuracy']}) "
                      f"and both classes predicted ({len(set(predicted))} predicted). The earlier model or baseline stays active.")

    version = f"v{len(list(db.scalars(select(ModelVersion.id).where(ModelVersion.version.is_not(None))))) + 1}"
    artifact.update({"version": version, "checkpoint": checkpoint.version, "cutoff": iso(checkpoint.cutoff), "parameters": params})
    data = json.dumps(artifact, sort_keys=True, separators=(",", ":"))
    digest = hashlib.sha256(data.encode()).hexdigest()
    run.version, run.artifact_path, run.sha256 = version, f"db:{version}.json", digest
    db.flush()
    db.add(ModelArtifact(model_version_id=run.id, data=data, sha256=digest))
    run.train_labels, run.validation_labels, run.metrics = len(train_part), len(val_part), json.dumps(metrics)
    db.flush()
    return run


def export_tree(tree, encoder: dict) -> dict:
    t = tree.tree_
    values = t.value[:, 0, :]  # weighted class shares per node; column 1 is Confirmed Threat
    return {
        "format": "triagekite-tree-1", "encoder": encoder,
        "tree": {
            "left": [int(v) for v in t.children_left], "right": [int(v) for v in t.children_right],
            "feature": [int(v) for v in t.feature], "threshold": [float(v) for v in t.threshold],
            "p_threat": [float(row[1] / row.sum()) if row.sum() else 0.0 for row in values],
            "samples": [int(v) for v in t.n_node_samples],  # unweighted training records (leaf support, P-05)
        },
    }


def walk(artifact: dict, x: list[float]) -> dict:
    tree, columns = artifact["tree"], artifact["encoder"]["columns"]
    node, path = 0, []
    while tree["left"][node] != -1:
        column, threshold = columns[tree["feature"][node]], tree["threshold"][node]
        goes_left = x[tree["feature"][node]] <= threshold
        if "=" in column:
            name, value = column.split("=", 1)
            path.append(f"{name} {'≠' if goes_left else '='} {value}")
        else:
            path.append(f"{column} {'≤' if goes_left else '>'} {threshold:g}")
        node = tree["left"][node] if goes_left else tree["right"][node]
    return {"leaf": node, "p": tree["p_threat"][node], "support": tree["samples"][node], "path": path}


# ------------------------------------------------------------------ integrity, scoring, activation

def load_verified(run: ModelVersion) -> dict:
    """Read the stored artifact only if its SHA-256 matches the model record (NFR-SEC-14). JSON only:
    nothing is executed. The artifact table is append-only, so the tree cannot be changed through the app."""
    if run.artifact is None:
        raise ApiError(409, "integrity_failed", f"Model {run.version} has no stored artifact.")
    data = run.artifact.data.encode()
    if hashlib.sha256(data).hexdigest() != run.sha256:
        raise ApiError(409, "integrity_failed", f"Model {run.version} failed its integrity check (SHA-256 mismatch).")
    return json.loads(data)


def integrity(run: ModelVersion) -> str | None:
    """OK when the stored artifact still matches the recorded SHA-256 (Model Versions integrity column)."""
    if run.sha256 is None:
        return None
    if run.artifact is None:
        return "Missing file"
    return "OK" if hashlib.sha256(run.artifact.data.encode()).hexdigest() == run.sha256 else "Hash mismatch"


def confusion(metrics: dict) -> dict | None:
    """The stored confusion matrix, or one rebuilt from recall and class counts for models trained before it was kept."""
    if metrics.get("confusion"):
        return metrics["confusion"]
    val = metrics.get("validation")
    if not val or metrics.get("recall_confirmed_threat") is None:
        return None
    ct_ct = round(metrics["recall_confirmed_threat"] * val["confirmed_threat"])
    fp_fp = round(metrics["recall_false_positive"] * val["false_positive"])
    return {"ct_ct": ct_ct, "ct_fp": val["confirmed_threat"] - ct_ct, "fp_fp": fp_fp, "fp_ct": val["false_positive"] - fp_fp}


def score_alert(alert: Alert, artifact: dict | None, version: str | None) -> None:
    """C-RP-01/02: support rule, then severity-1 protection, then clip to 0–100. The raw sum is kept."""
    alert.prev_s_final = alert.s_final
    if artifact is None:
        alert.s_final, alert.s_final_raw, alert.a_learned, alert.a_raw = alert.s_base, alert.s_base, None, None
        alert.p_threat = alert.leaf_id = alert.leaf_support = None
        alert.model_version = None
        return
    s = final_score(alert, artifact)
    alert.a_raw, alert.a_learned, alert.s_final_raw, alert.s_final = s["a_raw"], s["a_learned"], s["s_final_raw"], s["s_final"]
    alert.p_threat, alert.leaf_id, alert.leaf_support, alert.model_version = s["p"], s["leaf"], s["support"], version


def final_score(alert: Alert, artifact: dict) -> dict:
    """The calculated S_final under a model, without changing the alert (also used by Evaluation, C-EV-01)."""
    p = P()
    result = walk(artifact, encode(raw_features(alert), artifact["encoder"]))
    adjustment = p["adjustment_c"] * (2 * result["p"] - 1)
    applied = adjustment if result["support"] >= p["leaf_support"] else 0.0
    if alert.severity == 1 and applied < 0:
        applied = 0.0
    raw = alert.s_base + applied
    return {"a_raw": round(adjustment, 2), "a_learned": round(applied, 2), "s_final_raw": round(raw, 2),
            "s_final": round(min(max(raw, 0.0), 100.0), 2), "p": round(result["p"], 4), "leaf": result["leaf"],
            "support": result["support"], "low_support": result["support"] < p["leaf_support"], "path": result["path"]}


def explain_model(alert: Alert, run: ModelVersion | None) -> dict | None:
    """Decision path from the tree of the model that produced the alert's current score."""
    if run is None or alert.model_version != run.version:
        return None
    try:
        artifact = load_verified(run)
    except ApiError as failure:
        return {"error": failure.message}
    result = walk(artifact, encode(raw_features(alert), artifact["encoder"]))
    return {"version": run.version, "checkpoint": artifact["checkpoint"], "cutoff": artifact["cutoff"], "path": result["path"],
            "leaf": result["leaf"], "support": result["support"], "p_threat": round(result["p"], 4)}


def active_model(db: Session) -> ModelVersion | None:
    return db.scalar(select(ModelVersion).where(ModelVersion.active.is_(True)))


def fallback_reason(db: Session) -> str:
    state = db.get(SystemState, "fallback_reason")
    return state.value if state else NO_MODEL


def _set_state(db: Session, key: str, value: str | None) -> None:
    state = db.get(SystemState, key)
    if value is None:
        if state:
            db.delete(state)
    elif state:
        state.value = value
    else:
        db.add(SystemState(key=key, value=value))


def rescore_all(db: Session, artifact: dict | None, version: str | None, event: str) -> dict:
    """Re-score every alert and add one priority record each (C-RP-03). Returns the Rose/Fell summary."""
    threshold = P()["change_points"]
    rose = fell = unchanged = moved_open = open_alerts = 0
    now = utcnow()
    records = []
    for alert in db.scalars(select(Alert)):
        before = alert.s_final
        score_alert(alert, artifact, version)
        change = alert.s_final - before
        rose += change >= threshold
        fell += change <= -threshold
        unchanged += abs(change) < threshold
        if alert.review_status != "Reviewed":
            open_alerts += 1
            moved_open += abs(change) >= threshold
        records.append(PriorityRecord(alert_id=alert.id, time=now, event=event, s_base=alert.s_base, a_learned=alert.a_learned,
                                      s_final=alert.s_final, model_version=version, weights_version=alert.weights_version))
    db.add_all(records)
    return {"rose": rose, "fell": fell, "unchanged": unchanged, "open_alerts": open_alerts, "open_moved": moved_open,
            "open_moved_share": round(moved_open / open_alerts, 4) if open_alerts else 0.0}


def activate(db: Session, run: ModelVersion, *, restore: bool) -> dict:
    if run.status != "Validated":
        raise ApiError(409, "not_validated", f"Only a Validated model can be activated; {run.version or 'this run'} is {run.status}.")
    if restore and run.activated_at is None:
        raise ApiError(409, "never_active", f"{run.version} was never active. Use Activate instead.")
    if run.active:
        raise ApiError(409, "already_active", f"{run.version} is already active.")
    artifact = load_verified(run)  # integrity check first (C-LN-02)
    current = active_model(db)
    if current:
        current.active = False
    run.active, run.activated_at = True, utcnow()
    _set_state(db, "fallback_reason", None)
    return rescore_all(db, artifact, run.version, "Model restored" if restore else "Model activated")


def enter_fallback(db: Session, reason: str) -> dict:
    """C-LN-03: rank by S_base, record the reason, hide nothing."""
    current = active_model(db)
    if current:
        current.active = False
    _set_state(db, "fallback_reason", reason)
    return rescore_all(db, None, None, "Baseline fallback")


def scoring_model(db: Session) -> tuple[dict | None, str | None]:
    """The artifact used to score newly imported alerts; a failed integrity check switches to fallback."""
    run = active_model(db)
    if run is None:
        return None, None
    try:
        return load_verified(run), run.version
    except ApiError as failure:
        enter_fallback(db, f"Model error: {failure.message}")
        return None, None


def model_status(db: Session) -> dict:
    run = active_model(db)
    if run:
        return {"active": True, "version": run.version, "activated_at": iso(run.activated_at), "fallback": None}
    return {"active": False, "version": None, "activated_at": None, "fallback": fallback_reason(db)}
