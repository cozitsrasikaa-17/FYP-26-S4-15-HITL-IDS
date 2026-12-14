"""Read-only dashboard projections of imported alerts and saved decisions."""
from typing import Literal

from fastapi import APIRouter, Depends

from auth import CurrentUser, import_user, report_user
from database import connect_db

router = APIRouter(prefix="/api")


@router.get("/stats/overview")
def overview_stats(user: CurrentUser):
    with connect_db() as db:
        db.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        totals = db.execute("""
            SELECT count(*) AS total_alerts, count(*) - count(event_hour) AS missing_time,
                   (SELECT count(DISTINCT alert_id) FROM live_reviews) AS reviewed
            FROM smoke_alerts
            """).fetchone()
        severity = db.execute("""
            SELECT coalesce(original_severity::text, 'unknown') AS label, count(*) AS count
            FROM smoke_alerts GROUP BY original_severity
            """).fetchall()
        categories = db.execute("""
            SELECT category, count(*) AS count FROM smoke_alerts
            GROUP BY category ORDER BY count DESC, category
            """).fetchall()
        signatures = db.execute("""
            SELECT signature AS label, count(*) AS count FROM smoke_alerts
            GROUP BY signature ORDER BY count DESC, signature LIMIT 5
            """).fetchall()
        hours = db.execute("""
            SELECT extract(epoch FROM event_hour)::bigint AS hour, count(*) AS count
            FROM smoke_alerts WHERE event_hour IS NOT NULL
            GROUP BY event_hour ORDER BY event_hour DESC LIMIT 168
            """).fetchall()
        activity = db.execute("""
            SELECT (recorded_at AT TIME ZONE 'UTC')::date AS date, count(*) AS count
            FROM live_reviews
            WHERE (recorded_at AT TIME ZONE 'UTC')::date >= (now() AT TIME ZONE 'UTC')::date - 6
              AND (%(actor)s::text IS NULL OR analyst = %(actor)s)
            GROUP BY 1 ORDER BY 1
            """, {"actor": user["username"] if user["role"] == "analyst" else None}).fetchall()
        pending = db.execute("""
            SELECT id, event_timestamp, signature, src_ip, dest_ip FROM smoke_alerts a
            WHERE original_severity = 1 AND NOT EXISTS (
                SELECT 1 FROM live_reviews r WHERE r.alert_id = a.id)
            ORDER BY id DESC LIMIT 5
            """).fetchall()

    reviewed = totals.pop("reviewed")
    return {
        **totals,
        "review_status_counts": {"unreviewed": totals["total_alerts"] - reviewed, "reviewed": reviewed},
        "severity_counts": {"1": 0, "2": 0, "3": 0, **{s["label"]: s["count"] for s in severity}},
        "category_counts": categories,
        "top_signatures": signatures,
        "hourly": hours[::-1],
        "reviews_per_day": activity,
        "latest_unreviewed_severity_1_alerts": pending,
    }


@router.get("/stats/analytics")
def analytics(user: CurrentUser, days: Literal["7", "30", "90", "all"] = "30"):
    # Scope before aggregating so that analyst accounts only see their own decisions.
    params = {"actor": user["username"] if user["role"] == "analyst" else None,
              "days": None if days == "all" else int(days)}
    with connect_db() as db:
        rows = db.execute("""
            WITH saves AS (
                SELECT r.*, (r.recorded_at AT TIME ZONE 'UTC')::date AS day,
                       a.signature, a.imported_at,
                       row_number() OVER (PARTITION BY r.alert_id ORDER BY r.id DESC) AS position
                FROM live_reviews r JOIN smoke_alerts a ON a.id = r.alert_id
                WHERE (%(actor)s::text IS NULL OR r.analyst = %(actor)s)
                  AND (%(days)s::integer IS NULL OR (r.recorded_at AT TIME ZONE 'UTC')::date
                         > (now() AT TIME ZONE 'UTC')::date - %(days)s::integer)
            )
            SELECT day, analyst, signature, grouping(day, analyst, signature) AS level,
                   count(*) AS saves, count(*) FILTER (WHERE kind = 'Revision') AS revisions,
                   count(*) FILTER (WHERE position = 1) AS alerts,
                   count(*) FILTER (WHERE classification = 'Confirmed Threat') AS threats,
                   count(*) FILTER (WHERE classification = 'False Positive') AS false_positives,
                   count(*) FILTER (WHERE classification = 'Needs Investigation') AS investigations,
                   count(*) FILTER (WHERE position = 1 AND classification = 'False Positive') AS latest_fp,
                   percentile_cont(0.5) WITHIN GROUP (
                       ORDER BY extract(epoch FROM recorded_at - imported_at) / 60
                   ) FILTER (WHERE kind = 'Original' AND recorded_at >= imported_at) AS median_minutes
            FROM saves
            GROUP BY GROUPING SETS ((), (day), (analyst), (signature))
            ORDER BY day, alerts DESC, saves DESC, signature, analyst
            """, params).fetchall()
    return {
        "totals": next(row for row in rows if row["level"] == 7),
        "daily": [row for row in rows if row["level"] == 3],
        "reviewers": [row for row in rows if row["level"] == 5],
        "signatures": [row for row in rows if row["level"] == 6][:10],
    }


@router.get("/status-history")
def status_history(user: CurrentUser):
    with connect_db() as db:
        rows = db.execute("""
            SELECT r.id, r.alert_id, a.signature, r.analyst, r.kind, r.classification, r.recorded_at,
                   lag(r.classification) OVER (PARTITION BY alert_id, analyst ORDER BY r.id) AS previous
            FROM live_reviews r JOIN smoke_alerts a ON a.id = r.alert_id
            WHERE (%(actor)s::text IS NULL OR r.analyst = %(actor)s)
            ORDER BY r.id DESC LIMIT 100
            """, {"actor": user["username"] if user["role"] == "analyst" else None}).fetchall()
    return {"events": rows}


@router.get("/conflicts", dependencies=[Depends(report_user)])
def conflicts():
    with connect_db() as db:
        rows = db.execute("""
            WITH latest AS (
                SELECT DISTINCT ON (alert_id, analyst) alert_id, analyst, classification, id
                FROM live_reviews ORDER BY alert_id, analyst, id DESC
            )
            SELECT alert_id AS id, signature,
                   string_agg(analyst || ' · ' || classification, ' / ' ORDER BY analyst) AS decisions
            FROM latest JOIN smoke_alerts a ON a.id = alert_id
            GROUP BY alert_id, signature HAVING count(DISTINCT classification) > 1
            ORDER BY max(latest.id) DESC LIMIT 100
            """).fetchall()
    return {"conflicts": rows}


@router.get("/admin/users", dependencies=[Depends(import_user)])
def account_list():
    with connect_db() as db:
        rows = db.execute("""
            SELECT u.username AS id, role, coalesce(locked_until > now(), false) AS locked,
                   (SELECT max(recorded_at) FROM live_signin_events e
                    WHERE e.username = u.username AND outcome = 'success') AS last_login
            FROM live_users u ORDER BY u.username
            """).fetchall()
    return {"users": rows}


@router.get("/admin/audit-log", dependencies=[Depends(import_user)])
def audit_log():
    with connect_db() as db:
        rows = db.execute("""
            SELECT 'login-' || id AS id, recorded_at, coalesce(username, 'Unknown') AS username,
                   'Sign-in · ' || outcome AS action, NULL::bigint AS alert_id FROM live_signin_events
            UNION ALL
            SELECT 'review-' || id, recorded_at, analyst, kind || ' · ' || classification, alert_id
            FROM live_reviews ORDER BY recorded_at DESC LIMIT 100
            """).fetchall()
    return {"events": rows}
