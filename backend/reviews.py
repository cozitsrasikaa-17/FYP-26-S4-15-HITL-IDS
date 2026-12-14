from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from auth import CurrentUser, report_user
from database import connect_db

router = APIRouter(prefix="/api")
REASONS = {
    "Confirmed Threat": ("Confirmed malicious", "Policy violation", "Other"),
    "False Positive": ("Authorised test", "Known scanner", "Internal admin tool", "Other"),
    "Needs Investigation": ("Insufficient evidence", "Insufficient context"),
}


class ReviewDecision(BaseModel):
    classification: Literal["Confirmed Threat", "False Positive", "Needs Investigation"]
    reason: str = Field(max_length=100)
    confidence: Literal["Low", "Medium", "High"]
    note: str = Field(default="", max_length=2000)
    previous_id: int | None = Field(default=None, gt=0, le=2**63 - 1)


def init_reviews(db):
    db.execute("""
        CREATE TABLE IF NOT EXISTS live_reviews (
            id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            alert_id BIGINT NOT NULL REFERENCES smoke_alerts(id),
            analyst TEXT NOT NULL REFERENCES live_users(username),
            classification TEXT NOT NULL,
            reason TEXT NOT NULL,
            confidence TEXT NOT NULL,
            note TEXT NOT NULL,
            kind TEXT NOT NULL CHECK (kind IN ('Original', 'Revision')),
            recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS live_reviews_alert_id ON live_reviews (alert_id, id DESC);
        CREATE INDEX IF NOT EXISTS live_reviews_analyst_id ON live_reviews (analyst, id DESC)
        """)


def latest_review(db, alert_id, analyst):
    return db.execute("""
        SELECT * FROM live_reviews WHERE alert_id = %s AND analyst = %s ORDER BY id DESC LIMIT 1
        """, (alert_id, analyst)).fetchone()


@router.post("/alerts/{alert_id}/reviews")
def save_review(alert_id: int, decision: ReviewDecision, user: CurrentUser):
    note = decision.note.strip()
    if "\x00" in note or decision.reason not in REASONS[decision.classification]:
        raise HTTPException(422, "Choose a valid reason for the classification and check the note")
    if decision.reason == "Other" and not note:
        raise HTTPException(422, "Add a note when you choose Other")

    values = (decision.classification, decision.reason, decision.confidence, note)
    username = user["username"]
    with connect_db() as db:
        alert = db.execute("SELECT id FROM smoke_alerts WHERE id = %s FOR UPDATE", (alert_id,)).fetchone()
        if alert is None:
            raise HTTPException(404, "Alert not found")

        previous = latest_review(db, alert_id, username)
        if previous and tuple(previous[key] for key in ("classification", "reason", "confidence", "note")) == values:
            return previous
        if decision.previous_id != (previous["id"] if previous else None):
            raise HTTPException(409, "This alert's review changed. Reload the alert before saving.")

        return db.execute("""
            INSERT INTO live_reviews (alert_id, analyst, classification, reason, confidence, note, kind)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            RETURNING *
            """, (alert_id, username, *values, "Revision" if previous else "Original")).fetchone()


@router.get("/feedback")
def feedback(
    user: CurrentUser,
    alert_id: Annotated[int | None, Query(gt=0, le=2**63 - 1)] = None,
    before: Annotated[int | None, Query(gt=0, le=2**63 - 1)] = None,
):
    size = user["feedback_rows"]
    with connect_db() as db:
        rows = db.execute("""
            SELECT r.*, a.signature FROM live_reviews AS r
            JOIN smoke_alerts AS a ON a.id = r.alert_id
            WHERE (%(alert)s::bigint IS NULL OR r.alert_id = %(alert)s)
              AND (%(before)s::bigint IS NULL OR r.id < %(before)s)
              AND (%(analyst)s::text IS NULL OR r.analyst = %(analyst)s)
            ORDER BY r.id DESC LIMIT %(limit)s
            """, {"alert": alert_id, "before": before, "limit": size + 1, "analyst": user["username"] if user["role"] == "analyst" else None}).fetchall()
    return {"reviews": rows[:size], "next_before": rows[size - 1]["id"] if len(rows) > size else None}


@router.get("/reports/review-summary", dependencies=[Depends(report_user)])
def review_summary():
    with connect_db() as db:
        db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        totals = db.execute("""
            SELECT (SELECT count(*) FROM smoke_alerts) AS total_alerts,
                   count(DISTINCT alert_id) AS reviewed_alerts,
                   count(*) AS saved_decisions,
                   count(*) FILTER (WHERE kind = 'Revision') AS revisions
            FROM live_reviews
            """).fetchone()
        breakdown = db.execute("""
            WITH latest AS (
                SELECT DISTINCT ON (alert_id) alert_id, classification
                FROM live_reviews
                ORDER BY alert_id, id DESC
            )
            SELECT classification, count(*) AS count FROM latest GROUP BY classification
            """).fetchall()
    counts = {row["classification"]: row["count"] for row in breakdown}
    return {**totals, "classifications": [{"label": label, "count": counts.get(label, 0)} for label in REASONS]}
