import hashlib
import json
import os
from datetime import datetime, timezone
from contextlib import asynccontextmanager
from ipaddress import ip_address
from typing import Annotated, Literal

from fastapi import Depends, FastAPI, File, HTTPException, Query, UploadFile

from auth import CurrentUser, bootstrap_accounts, current_user, import_user, init_auth, router as auth_router
from dashboard import router as dashboard_router
from database import connect_db
from reviews import init_reviews, latest_review, router as review_router

# Allow room for the multipart envelope under Vercel's default request limit.
MAX_UPLOAD_MIB = 4 if os.getenv("VERCEL") == "1" else 5
MAX_UPLOAD_BYTES = MAX_UPLOAD_MIB * 1024 * 1024


def network_address(value):
    if not isinstance(value, str) or "%" in value:
        return None
    try:
        return str(ip_address(value))
    except ValueError:
        return None


def alert_dimensions(event):
    category = event["alert"].get("category")
    category = category.strip() if isinstance(category, str) else ""
    category = category.replace("\x00", "").encode("utf-8", "replace").decode() or "Uncategorised"
    try:
        dt = datetime.fromisoformat(event.get("timestamp") or "")
        hour = dt.astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0) if dt.tzinfo else None
    except (TypeError, ValueError, OverflowError):
        hour = None
    return network_address(event.get("src_ip")), network_address(event.get("dest_ip")), category, hour


def migrate_alerts(db):
    db.execute("""
        ALTER TABLE smoke_alerts
            ADD COLUMN IF NOT EXISTS src_ip TEXT,
            ADD COLUMN IF NOT EXISTS dest_ip TEXT,
            ADD COLUMN IF NOT EXISTS category TEXT,
            ADD COLUMN IF NOT EXISTS event_hour TIMESTAMPTZ,
            ADD COLUMN IF NOT EXISTS imported_at TIMESTAMPTZ;
        ALTER TABLE smoke_alerts ALTER COLUMN imported_at SET DEFAULT now();
        CREATE INDEX IF NOT EXISTS smoke_event_hour ON smoke_alerts (event_hour)
        """)
    # Preserve unknown import times for rows created before tracking began.
    with db.cursor(name="old_alerts") as alerts, db.cursor() as updates:
        alerts.execute("SELECT id, raw_eve FROM smoke_alerts WHERE category IS NULL")
        while rows := alerts.fetchmany(500):
            updates.executemany("""
                UPDATE smoke_alerts SET src_ip = %s, dest_ip = %s, category = %s, event_hour = %s
                WHERE id = %s
                """, [(*alert_dimensions(json.loads(row["raw_eve"])), row["id"]) for row in rows])


def install_schema(db):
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
    migrate_alerts(db)
    init_auth(db)
    init_reviews(db)


@asynccontextmanager
async def lifespan(app: FastAPI):
    with connect_db() as db:
        # Multiple cold starts may share one Neon database. Apply DDL once per
        # schema version, under a transaction-scoped lock compatible with pooling.
        db.execute("SELECT pg_advisory_xact_lock(321, 1514)")
        db.execute("""
            CREATE TABLE IF NOT EXISTS triagekite_migrations (
                version integer PRIMARY KEY, installed_at timestamptz NOT NULL DEFAULT now()
            )
            """)
        if not db.execute("SELECT version FROM triagekite_migrations WHERE version = 1").fetchone():
            install_schema(db)
            db.execute("INSERT INTO triagekite_migrations (version) VALUES (1)")
        bootstrap_accounts(db)
    yield


app = FastAPI(title="HITL IDS API", lifespan=lifespan)
app.include_router(auth_router)
app.include_router(review_router)
app.include_router(dashboard_router)


@app.middleware("http")
async def prevent_api_caching(request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.get("/api/health/db")
def database_health():
    with connect_db() as db:
        db.execute("SELECT 1").fetchone()

    return {"database": "ok"}


def insert_batch(db, batch, ids):
    # Pipeline inserts to avoid one network round trip per alert on Neon.
    with db.cursor() as cursor:
        cursor.executemany("""
            INSERT INTO smoke_alerts (
                event_hash, event_timestamp, signature_id, signature, original_severity,
                raw_eve, src_ip, dest_ip, category, event_hour
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (event_hash) DO NOTHING RETURNING id
            """, batch, returning=True)
        while True:
            row = cursor.fetchone()
            if row:
                ids.append(row["id"])
            if not cursor.nextset():
                break


@app.post("/api/imports", dependencies=[Depends(import_user)])
def import_alerts(file: UploadFile = File(...)):
    content = file.file.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, f"Upload must be {MAX_UPLOAD_MIB} MiB or smaller")

    try:
        lines = content.decode("utf-8-sig").splitlines()
    except UnicodeDecodeError:
        raise HTTPException(400, "Upload a UTF-8 EVE JSON file") from None

    valid = skipped = rejected = 0
    batch = []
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

            valid += 1
            batch.append((event_hash, timestamp, signature_id, signature, severity, line, *alert_dimensions(event)))
            if len(batch) == 250:
                insert_batch(db, batch, alert_ids)
                batch.clear()
        if batch:
            insert_batch(db, batch, alert_ids)

    imported = len(alert_ids)
    duplicates = valid - imported
    return {
        "imported": imported,
        "duplicates": duplicates,
        "skipped_non_alerts": skipped,
        "rejected": rejected,
        "alert_ids": alert_ids,
    }


@app.get("/api/alerts", dependencies=[Depends(current_user)])
def list_alerts(
    q: Annotated[str, Query(max_length=200)] = "",
    severity: Literal["1", "2", "3", "other"] | None = None,
    reviewStatus: Literal["reviewed", "unreviewed"] | None = None,
    category: str | None = None,
    signature: str | None = None,
    hour: Annotated[int | None, Query(ge=-62135596800, le=253402300799)] = None,
    before: Annotated[int | None, Query(gt=0, le=2**63-1)] = None,
):
    term = q.strip().lower()
    if any("\x00" in value for value in (term, category or "", signature or "")):
        raise HTTPException(422, "Search text contains an unsupported character")
    id_term = term.removeprefix("#") or term
    address_term = network_address(term) or term
    with connect_db() as db:
        alerts = db.execute(
            """
            SELECT id, event_timestamp, signature_id, signature, original_severity, src_ip, dest_ip,
                   EXISTS (SELECT 1 FROM live_reviews AS r WHERE r.alert_id = a.id) AS reviewed
            FROM smoke_alerts AS a
            WHERE (%(term)s = ''
               OR strpos(id::text, %(id)s) > 0
               OR strpos(signature_id::text, %(term)s) > 0
               OR strpos(lower(signature), %(term)s) > 0
               OR strpos(src_ip, %(address)s) > 0
               OR strpos(dest_ip, %(address)s) > 0)
              AND (%(category)s::text IS NULL OR category = %(category)s)
              AND (%(signature)s::text IS NULL OR signature = %(signature)s)
              AND (%(hour)s::bigint IS NULL OR event_hour = to_timestamp(%(hour)s))
              AND (%(before)s::bigint IS NULL OR id < %(before)s)
              AND (%(severity)s::text IS NULL OR %(severity)s =
                   CASE WHEN original_severity IN (1,2,3) THEN original_severity::text ELSE 'other' END)
              AND (%(reviewed)s::boolean IS NULL OR %(reviewed)s =
                   EXISTS (SELECT 1 FROM live_reviews AS r WHERE r.alert_id = a.id))
            ORDER BY id DESC
            LIMIT 101
            """,
            {"term": term, "id": id_term, "address": address_term,
             "category": category, "signature": signature, "hour": hour, "before": before, "severity": severity,
             "reviewed": None if reviewStatus is None else reviewStatus == "reviewed"},
        ).fetchall()

    return {"alerts": alerts[:100], "next_before": alerts[99]["id"] if len(alerts) > 100 else None}


@app.get("/api/alerts/{alert_id}")
def get_alert(alert_id: int, user: CurrentUser):
    with connect_db() as db:
        db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        alert = db.execute(
            """
            SELECT id, event_timestamp, signature_id, signature,
                   original_severity, src_ip, dest_ip, raw_eve,
                   EXISTS (SELECT 1 FROM live_reviews AS r WHERE r.alert_id = a.id) AS reviewed
            FROM smoke_alerts AS a
            WHERE id = %s
            """,
            (alert_id,),
        ).fetchone()

        if alert is None:
            raise HTTPException(404, "Alert not found")
        return {**alert, "my_review": latest_review(db, alert_id, user["username"])}
