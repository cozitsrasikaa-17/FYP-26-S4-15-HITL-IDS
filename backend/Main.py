import hashlib
import json
import os
from collections import Counter
from contextlib import asynccontextmanager
from ipaddress import ip_address
from pathlib import Path
from typing import Annotated

import psycopg
from dotenv import load_dotenv
from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from psycopg.rows import dict_row

load_dotenv(Path(__file__).resolve().parent.parent / ".env")

MAX_UPLOAD_BYTES = 5 * 1024 * 1024


def connect_db():
    return psycopg.connect(
        host=os.getenv("POSTGRES_HOST", "127.0.0.1"),
        port=os.getenv("POSTGRES_PORT", "5433"),
        dbname="hitl_ids",
        user="hitl_app",
        password=os.environ["POSTGRES_PASSWORD"],
        connect_timeout=5,
        row_factory=dict_row,
    )


def network_address(value):
    if not isinstance(value, str) or "%" in value:
        return None
    try:
        return str(ip_address(value))
    except ValueError:
        return None


def add_network_columns(db):
    # The schema check and historical backfill run under the same transaction.
    db.execute("LOCK TABLE smoke_alerts IN ACCESS EXCLUSIVE MODE")
    columns = db.execute(
        """
        SELECT attname FROM pg_attribute
        WHERE attrelid = 'smoke_alerts'::regclass AND NOT attisdropped
          AND attname IN ('src_ip', 'dest_ip')
        """
    ).fetchall()
    if len(columns) == 2:
        return

    db.execute("""
        ALTER TABLE smoke_alerts
            ADD COLUMN IF NOT EXISTS src_ip TEXT,
            ADD COLUMN IF NOT EXISTS dest_ip TEXT
        """)
    with db.cursor(name="old_alert_addresses") as alerts, db.cursor() as updates:
        alerts.execute("SELECT id, raw_eve FROM smoke_alerts")
        while rows := alerts.fetchmany(500):
            addresses = []
            for row in rows:
                event = json.loads(row["raw_eve"])
                addresses.append((network_address(event.get("src_ip")), network_address(event.get("dest_ip")), row["id"]))
            updates.executemany("UPDATE smoke_alerts SET src_ip = %s, dest_ip = %s WHERE id = %s", addresses)


@asynccontextmanager
async def lifespan(app: FastAPI):
    with connect_db() as db:
        db.execute(
            """
            CREATE TABLE IF NOT EXISTS smoke_alerts (
                id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
                event_hash TEXT NOT NULL UNIQUE,
                event_timestamp TEXT,
                signature_id BIGINT NOT NULL,
                signature TEXT NOT NULL,
                original_severity INTEGER,
                raw_eve TEXT NOT NULL,
                src_ip TEXT,
                dest_ip TEXT
            )
            """
        )
        add_network_columns(db)
    yield


app = FastAPI(title="HITL IDS API", lifespan=lifespan)


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/health/db")
def database_health():
    with connect_db() as db:
        db.execute("SELECT 1").fetchone()

    return {"database": "ok"}


@app.post("/api/imports")
def import_alerts(file: UploadFile = File(...)):
    content = file.file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, "Upload must be 5 MiB or smaller")

    try:
        lines = content.decode("utf-8-sig").splitlines()
    except UnicodeDecodeError:
        raise HTTPException(400, "Upload a UTF-8 EVE JSON file") from None

    imported = duplicates = skipped = rejected = 0
    alert_ids = []

    with connect_db() as db:
        for line in lines:
            if not line.strip():
                continue

            try:
                event = json.loads(line)
            except (ValueError, RecursionError):
                rejected += 1
                continue

            if not isinstance(event, dict):
                rejected += 1
                continue

            if event.get("event_type") != "alert":
                skipped += 1
                continue

            alert = event.get("alert")
            if not isinstance(alert, dict):
                rejected += 1
                continue

            signature_id = alert.get("signature_id")
            signature = alert.get("signature")
            severity = alert.get("severity")
            timestamp = event.get("timestamp")

            if (
                type(signature_id) is not int
                or not 0 <= signature_id <= 4_294_967_295
                or not isinstance(signature, str)
                or not signature.strip()
                or (
                    severity is not None
                    and (
                        type(severity) is not int
                        or not 0 <= severity <= 2_147_483_647
                    )
                )
                or (timestamp is not None and not isinstance(timestamp, str))
                or "\x00" in line
            ):
                rejected += 1
                continue

            try:
                for value in (signature, timestamp):
                    if value is not None:
                        if "\x00" in value:
                            raise ValueError("Null character in text field")
                        value.encode("utf-8")

                canonical = json.dumps(event, sort_keys=True, separators=(",", ":"))
            except (ValueError, RecursionError):
                rejected += 1
                continue

            event_hash = hashlib.sha256(canonical.encode("utf-8")).hexdigest()

            row = db.execute(
                """
                INSERT INTO smoke_alerts (
                    event_hash, event_timestamp, signature_id,
                    signature, original_severity, raw_eve, src_ip, dest_ip
                )
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (event_hash) DO NOTHING
                RETURNING id
                """,
                (
                    event_hash, timestamp, signature_id, signature, severity, line,
                    network_address(event.get("src_ip")), network_address(event.get("dest_ip")),
                ),
            ).fetchone()

            if row is None:
                duplicates += 1
            else:
                imported += 1
                alert_ids.append(row["id"])

    return {
        "imported": imported,
        "duplicates": duplicates,
        "skipped_non_alerts": skipped,
        "rejected": rejected,
        "alert_ids": alert_ids,
    }


@app.get("/api/alerts")
def list_alerts(q: Annotated[str, Query(max_length=200)] = ""):
    term = q.strip().lower()
    if "\x00" in term:
        raise HTTPException(422, "Search text contains an unsupported character")
    id_term = term.removeprefix("#") or term
    address_term = network_address(term) or term
    with connect_db() as db:
        alerts = db.execute(
            """
            SELECT id, event_timestamp, signature_id, signature, original_severity, src_ip, dest_ip
            FROM smoke_alerts
            WHERE %(term)s = ''
               OR strpos(id::text, %(id)s) > 0
               OR strpos(signature_id::text, %(term)s) > 0
               OR strpos(lower(signature), %(term)s) > 0
               OR strpos(src_ip, %(address)s) > 0
               OR strpos(dest_ip, %(address)s) > 0
            ORDER BY id DESC
            LIMIT 100
            """,
            {"term": term, "id": id_term, "address": address_term},
        ).fetchall()

    return {"alerts": alerts}


@app.get("/api/alerts/{alert_id}")
def get_alert(alert_id: int):
    with connect_db() as db:
        alert = db.execute(
            """
            SELECT id, event_timestamp, signature_id, signature,
                   original_severity, src_ip, dest_ip, raw_eve
            FROM smoke_alerts
            WHERE id = %s
            """,
            (alert_id,),
        ).fetchone()

    if alert is None:
        raise HTTPException(404, "Alert not found")

    return alert


@app.get("/api/stats/overview")
def overview_stats():
    severity_counts = Counter({"1": 0, "2": 0, "3": 0})
    category_counts = Counter()
    total_alerts = 0

    with connect_db() as db:
        with db.cursor(name="overview_alerts") as cursor:
            cursor.execute("SELECT original_severity, raw_eve FROM smoke_alerts")

            for row in cursor:
                total_alerts += 1

                severity = row["original_severity"]
                severity_key = str(severity) if severity is not None else "unknown"
                severity_counts[severity_key] += 1

                event = json.loads(row["raw_eve"])
                category = event["alert"].get("category")
                category = category.strip() if isinstance(category, str) else ""
                category_counts[category or "Uncategorised"] += 1

    return {
        "total_alerts": total_alerts,
        "severity_counts": dict(severity_counts),
        "category_counts": [
            {"category": name, "count": count}
            for name, count in sorted(category_counts.items())
        ],
    }
