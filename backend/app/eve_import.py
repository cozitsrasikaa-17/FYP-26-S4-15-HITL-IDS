"""Suricata EVE JSON import (A-IN-01 to A-IN-06, A01). Content is parsed as data and never executed."""
from __future__ import annotations

import bisect
import hashlib
import json
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta

from sqlalchemy import insert, literal, select
from sqlalchemy.orm import Session

from .config import settings
from .models import Alert, ImportBatch, ImportIssue, PriorityRecord, StatusChange, User
from .scoring import baseline, current_weights, zone_map

MAX_ISSUE_TEXT = 2000


class ImportRefused(Exception):
    """The whole file is rejected and nothing is stored."""


@dataclass
class Parsed:
    line: int
    raw: str
    event_time: datetime
    fields: dict


@dataclass
class Summary:
    accepted: list[Parsed] = field(default_factory=list)
    issues: list[tuple[int, str, str, str]] = field(default_factory=list)  # line, kind, reason, content
    non_alert: int = 0


def parse_timestamp(value) -> datetime | None:
    if not isinstance(value, str) or not value.strip():
        return None
    text = value.strip().replace("Z", "+00:00")
    if len(text) > 5 and text[-5] in "+-" and text[-4:].isdigit() and text[-3] != ":":
        text = text[:-2] + ":" + text[-2:]  # Suricata writes +0000
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        return None  # an EVE timestamp always carries its offset
    return parsed.astimezone(UTC).replace(tzinfo=None)


def _int(value, name: str, *, required: bool, low: int | None = None, high: int | None = None):
    if value is None:
        if required:
            raise ValueError(f"Missing field {name}")
        return None
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(f"{name} must be an integer")
    if (low is not None and value < low) or (high is not None and value > high):
        raise ValueError(f"{name} is out of range")
    return value


def _str(value, name: str, *, required: bool) -> str | None:
    if value is None or (isinstance(value, str) and not value.strip()):
        if required:
            raise ValueError(f"Missing field {name}")
        return None
    if not isinstance(value, str):
        raise ValueError(f"{name} must be text")
    return value.strip()


def parse_record(record: dict) -> tuple[datetime, dict]:
    event_time = parse_timestamp(record.get("timestamp"))
    if event_time is None:
        raise ValueError("Missing or invalid timestamp")
    alert = record.get("alert")
    if not isinstance(alert, dict):
        raise ValueError("Missing field alert")
    flow_id = record.get("flow_id")
    if flow_id is not None and (isinstance(flow_id, bool) or not isinstance(flow_id, int)):
        raise ValueError("flow_id must be an integer")
    fields = {
        "flow_id": str(flow_id) if flow_id is not None else None,
        "signature_id": _int(alert.get("signature_id"), "alert.signature_id", required=True, low=0),
        "signature": _str(alert.get("signature"), "alert.signature", required=True)[:512],
        "category": (_str(alert.get("category"), "alert.category", required=False) or "Uncategorised")[:255],
        "severity": _int(alert.get("severity"), "alert.severity", required=True, low=1, high=3),  # 1 High · 2 Medium · 3 Low
        "protocol": _str(record.get("proto"), "proto", required=True).upper()[:16],
        "app_proto": (_str(record.get("app_proto"), "app_proto", required=False) or None),
        "src_ip": _str(record.get("src_ip"), "src_ip", required=True)[:64],
        "dest_ip": _str(record.get("dest_ip"), "dest_ip", required=True)[:64],
        "src_port": _int(record.get("src_port"), "src_port", required=False, low=0, high=65535),
        "dest_port": _int(record.get("dest_port"), "dest_port", required=False, low=0, high=65535),
    }
    return event_time, fields


def read_file(content: bytes) -> Summary:
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise ImportRefused("The file is not UTF-8 text, so it cannot be an EVE JSON file.") from None
    lines = text.splitlines()
    if not any(line.strip() for line in lines):
        raise ImportRefused("The file is empty.")

    summary, readable = Summary(), 0
    for number, line in enumerate(lines, start=1):
        if not line.strip():
            continue
        snippet = line[:MAX_ISSUE_TEXT]
        try:
            record = json.loads(line)
        except (json.JSONDecodeError, RecursionError):
            summary.issues.append((number, "rejected", "Malformed JSON", snippet))
            continue
        if not isinstance(record, dict):
            summary.issues.append((number, "rejected", "Record is not a JSON object", snippet))
            continue
        readable += 1
        event_type = record.get("event_type")
        if event_type is None:
            summary.issues.append((number, "rejected", "Missing field event_type", snippet))
            continue
        if event_type != "alert":
            summary.non_alert += 1
            continue
        try:
            event_time, fields = parse_record(record)
        except ValueError as error:
            summary.issues.append((number, "rejected", str(error), snippet))
            continue
        summary.accepted.append(Parsed(number, line, event_time, fields))
    if readable == 0:
        raise ImportRefused("No readable EVE JSON records were found. Choose a line-delimited Suricata EVE file.")
    return summary


def dedup_key(item: Parsed) -> str:
    return f"{item.fields['flow_id'] or '-'}|{item.fields['signature_id']}|{item.event_time.isoformat()}"


def run_import(db: Session, *, user: User, file_name: str, content: bytes, batch_label: str | None, source: str | None = None) -> ImportBatch:
    from .routers.import_source import current_source  # imported here: the router imports this package's models
    approved = current_source(db)  # A01-FR07: the approved source is set by the System Admin, not per upload
    summary = read_file(content)
    params, zones = settings.params, zone_map(db)
    weights_version, weights = current_weights(db)  # the latest saved version applies to new imports only (C-SC-02)
    params = {**params, "version": weights_version, "baseline": {**params["baseline"], "weights": weights}}
    window = timedelta(hours=params["baseline"]["recurrence_window_hours"])

    # Duplicates: same flow ID, signature ID and timestamp, in the database or earlier in this file (A-IN-04).
    keys = [dedup_key(item) for item in summary.accepted]
    existing: set[str] = set()
    for start in range(0, len(keys), 500):
        existing.update(db.scalars(select(Alert.dedup_key).where(Alert.dedup_key.in_(keys[start:start + 500]))))
    fresh, duplicates, seen = [], 0, set()
    for item, key in zip(summary.accepted, keys):
        if key in existing or key in seen:
            duplicates += 1
            continue
        seen.add(key)
        fresh.append((item, key))

    # Recurrence: earlier alerts with the same signature in the previous 24 hours, fixed at import.
    times: dict[int, list[datetime]] = defaultdict(list)
    if fresh:
        lo = min(item.event_time for item, _ in fresh) - window
        hi = max(item.event_time for item, _ in fresh)
        sids = sorted({item.fields["signature_id"] for item, _ in fresh})
        for start in range(0, len(sids), 500):
            rows = db.execute(select(Alert.signature_id, Alert.event_time).where(
                Alert.signature_id.in_(sids[start:start + 500]), Alert.event_time >= lo, Alert.event_time <= hi))
            for sid, t in rows:
                times[sid].append(t)
        for item, _ in fresh:
            times[item.fields["signature_id"]].append(item.event_time)
        for values in times.values():
            values.sort()

    batch = ImportBatch(file_name=file_name[:255], sha256=hashlib.sha256(content).hexdigest(), size_bytes=len(content),
                        source=(source or approved["source"])[:255], source_version=approved["version"],
                        security_onion_version=approved["security_onion_version"], suricata_version=approved["suricata_version"],
                        ruleset=approved["ruleset"], replay_procedure=approved["replay_procedure"], batch_label=batch_label, zone_map_version=zones.version,
                        weights_version=str(params["version"]), imported_by=user.id)
    db.add(batch)
    db.flush()

    unknown, created = 0, []
    for item, key in fresh:
        f = item.fields
        series = times[f["signature_id"]]
        earlier = bisect.bisect_left(series, item.event_time) - bisect.bisect_left(series, item.event_time - window)
        score = baseline(f["severity"], f["category"], earlier, params)
        src_zone, dest_zone = zones.zone(f["src_ip"]), zones.zone(f["dest_ip"])
        if "Unknown" in (src_zone, dest_zone):
            unknown += 1
            for name, zone in (("src_ip", src_zone), ("dest_ip", dest_zone)):  # one entry per bad address
                if zone == "Unknown":
                    summary.issues.append((item.line, "unknown_zone",
                                           f"{name} '{f[name][:60]}' is not a valid IP; zone set to Unknown",
                                           item.raw[:MAX_ISSUE_TEXT]))
        alert = Alert(dedup_key=key, event_time=item.event_time, raw_eve=item.raw, import_id=batch.id, batch_label=batch_label,
                      src_zone=src_zone, dest_zone=dest_zone, s_base=score["s_base"], s_final=score["s_base"], severity_factor=score["severity_factor"],
                      category_factor=score["category_factor"], recurrence_factor=score["recurrence_factor"],
                      recurrence_count=earlier, weights_version=batch.weights_version, review_status="Unreviewed", **f)
        created.append(alert)

    # New alerts are scored by the active model, if any (a failed integrity check switches to fallback).
    from .learning import score_alert, scoring_model
    artifact, version = scoring_model(db)
    for alert in created:
        score_alert(alert, artifact, version)
        alert.prev_s_final = None
    db.add_all(created)
    db.flush()  # one batched INSERT ... RETURNING for every new alert
    # Write both histories in the same transaction without sending two extra rows per alert over the network.
    if created:
        scope = Alert.import_id == batch.id
        db.execute(insert(StatusChange.__table__).from_select(
            ["alert_id", "new", "username", "time"],
            select(Alert.id, Alert.review_status, literal("System"), literal(batch.imported_at)).where(scope)))
        db.execute(insert(PriorityRecord.__table__).from_select(
            ["alert_id", "time", "event", "s_base", "a_learned", "s_final", "model_version", "weights_version"],
            select(Alert.id, literal(batch.imported_at), literal("Imported"), Alert.s_base, Alert.a_learned,
                   Alert.s_final, Alert.model_version, Alert.weights_version).where(scope)))

    for line, kind, reason, text in sorted(summary.issues):
        db.add(ImportIssue(import_id=batch.id, line=line, kind=kind, reason=reason, content=text))
    batch.imported = len(fresh)
    batch.duplicates = duplicates
    batch.rejected = sum(1 for issue in summary.issues if issue[1] == "rejected")
    batch.non_alert = summary.non_alert
    batch.unknown_zone = unknown
    return batch
