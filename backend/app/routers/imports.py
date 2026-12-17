"""Data Import (System Admin only): upload an EVE JSON file and inspect each import's result."""
from __future__ import annotations

import re
import statistics
from collections import Counter
from datetime import timedelta
from pathlib import PurePath

from fastapi import APIRouter, Depends, File, Form, UploadFile
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db, iso
from ..deps import ADMIN, audit, require_roles
from ..errors import ApiError
from ..eve_import import ImportRefused, run_import
from ..models import Alert, ImportBatch, User

router = APIRouter(prefix="/api/imports", tags=["imports"])


def batch_row(batch: ImportBatch, *, issues: bool = False) -> dict:
    row = {
        "id": batch.id, "file_name": batch.file_name, "sha256": batch.sha256, "size_bytes": batch.size_bytes,
        "source": batch.source, "source_version": batch.source_version,
        "security_onion_version": batch.security_onion_version, "suricata_version": batch.suricata_version,
        "ruleset": batch.ruleset, "replay_procedure": batch.replay_procedure, "batch": batch.batch_label, "zone_map_version": batch.zone_map_version,
        "weights_version": batch.weights_version, "imported_by": batch.importer.username, "imported_at": iso(batch.imported_at),
        "imported": batch.imported, "rejected": batch.rejected, "duplicates": batch.duplicates,
        "non_alert": batch.non_alert, "unknown_zone": batch.unknown_zone,
        "result": "Completed with rejections" if batch.rejected else "Completed",
    }
    if issues:
        row["issues"] = [{"line": i.line, "kind": i.kind, "reason": i.reason, "content": i.content,
                          "field": issue_field(i.reason, i.kind), "excerpt": excerpt(i.content)}
                         for i in batch.issues[:1000] if i.kind == "rejected"]
        row["unknown_zone_values"] = [unknown_value(i) for i in batch.issues[:1000] if i.kind == "unknown_zone"]
    return row


FIELD = re.compile(r"(alert\.\w+|src_ip|dest_ip|src_port|dest_port|proto|flow_id|app_proto|event_type|timestamp)")


def issue_field(reason: str, kind: str) -> str:
    """The EVE field a rejection is about (wireframe 08 'Field' column)."""
    if reason.startswith(("Malformed JSON", "Record is not")):
        return "(whole line)"
    if reason == "Missing field alert":
        return "alert"
    found = FIELD.search(reason)
    return found.group(1) if found else "(whole line)"


def excerpt(content: str, size: int = 60) -> str:
    return content if len(content) <= size else content[:size] + "…"


def unknown_value(issue) -> dict:
    found = re.match(r"(src_ip|dest_ip) '(.*)' is not", issue.reason) or re.match(r"Address '(.*)' is not", issue.reason)
    if found and found.lastindex == 2:
        return {"line": issue.line, "field": found.group(1), "value": found.group(2)}
    return {"line": issue.line, "field": "address", "value": found.group(1) if found else issue.reason}


def minute_activity(db: Session, import_id: int) -> dict | None:
    """Imported alert records per minute of event time, with the burst line median + 3×MAD (wireframe 08).
    Median and MAD use every minute between the first and last record, empty minutes included. When MAD is 0
    (very regular traffic) it is taken as 1, so a single extra alert is not called a burst. The chart shows the
    20 minutes around the busiest minute."""
    times = [t.replace(second=0, microsecond=0) for (t,) in db.execute(select(Alert.event_time).where(Alert.import_id == import_id))]
    if not times:
        return None
    counts = Counter(times)
    first, last = min(counts), max(counts)
    span = int((last - first).total_seconds() // 60) + 1
    series = [counts.get(first + timedelta(minutes=m), 0) for m in range(span)] if span <= 200_000 else sorted(counts.values())
    median = statistics.median(series)
    mad = statistics.median(abs(v - median) for v in series)
    threshold = round(median + 3 * max(mad, 1), 1)
    peak = max(counts, key=lambda t: (counts[t], -t.timestamp()))
    start = max(first, min(peak - timedelta(minutes=9), last - timedelta(minutes=19))) if span > 20 else first
    window = [{"time": iso(start + timedelta(minutes=m)), "count": counts.get(start + timedelta(minutes=m), 0)}
              for m in range(min(span, 20))]
    bursts, run = [], None
    for point in window:
        if point["count"] > threshold:
            run = [run[0], point["time"]] if run else [point["time"], point["time"]]
        elif run:
            bursts.append(run)
            run = None
    if run:
        bursts.append(run)
    return {"minutes": window, "median": median, "mad": mad, "threshold": threshold, "span_minutes": span,
            "first": iso(first), "last": iso(last), "bursts": [{"start": a, "end": b} for a, b in bursts],
            "peak": {"time": iso(peak), "count": counts[peak]}}


@router.get("")
def list_imports(_admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> dict:
    rows = db.scalars(select(ImportBatch).order_by(ImportBatch.id.desc()))
    limits = {**settings.params["imports"], "max_bytes": settings.max_upload_bytes or settings.params["imports"]["max_bytes"]}
    return {"items": [batch_row(b) for b in rows], "limits": limits}


@router.get("/{import_id}")
def import_detail(import_id: int, _admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> dict:
    batch = db.get(ImportBatch, import_id)
    if batch is None:
        raise ApiError(404, "not_found", "No such import.")
    return {**batch_row(batch, issues=True), "activity": minute_activity(db, batch.id),
            "all_alerts": db.scalar(select(func.count()).select_from(Alert)) or 0}


@router.post("", status_code=201)
async def upload(file: UploadFile = File(...), batch: str = Form(""),
                 admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> dict:
    limits = settings.params["imports"]
    name = PurePath(file.filename or "upload").name
    if PurePath(name).suffix.lower() not in limits["allowed_extensions"]:
        raise ApiError(400, "wrong_file_type", "Only Suricata EVE JSON files (.json, .jsonl, .ndjson or .eve) can be imported.")
    batch_label = batch.strip().upper()
    if not batch_label:  # every alert belongs to a batch of the manifest (URS 6.11.4, 2.4.3)
        raise ApiError(400, "batch_required", f"Choose the batch of this file: {', '.join(limits['batches'])}.")
    if batch_label not in limits["batches"]:
        raise ApiError(400, "invalid_batch", f"Batch must be one of {', '.join(limits['batches'])}.")

    # Hosted on Vercel the request body is capped, so the limit there is 4 MiB; split bigger files on whole lines.
    max_bytes = settings.max_upload_bytes or limits["max_bytes"]
    chunks, size = [], 0
    while chunk := await file.read(1024 * 1024):
        size += len(chunk)
        if size > max_bytes:
            raise ApiError(413, "file_too_large", f"The file exceeds the {max_bytes // (1024 * 1024)} MB limit"
                           + (" on the hosted demo; split it on complete JSON lines." if settings.max_upload_bytes else "."))
        chunks.append(chunk)
    content = b"".join(chunks)

    try:
        result = run_import(db, user=admin, file_name=name, content=content, batch_label=batch_label)
    except ImportRefused as refused:
        db.rollback()
        audit(db, "Import refused", user=admin, target=name, detail=str(refused))
        db.commit()
        raise ApiError(400, "import_refused", f"{refused} Nothing was stored.") from None
    audit(db, "EVE import", user=admin, target=f"Import #{result.id}",
          detail=f"{name} · {result.imported} imported · {result.rejected} rejected · {result.duplicates} duplicates · "
                 f"{result.non_alert} non-alert skipped · SHA-256 {result.sha256[:12]}…")
    db.commit()
    db.refresh(result)
    return {**batch_row(result, issues=True), "activity": minute_activity(db, result.id),
            "all_alerts": db.scalar(select(func.count()).select_from(Alert)) or 0}
