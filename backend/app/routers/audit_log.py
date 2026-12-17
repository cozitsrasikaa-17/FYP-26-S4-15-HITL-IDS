"""Audit Log (A-RS-02, NFR-SEC-04, NFR-SEC-10). Read-only: there is no route that edits or deletes an entry."""
from __future__ import annotations

import csv
import io

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..db import get_db, iso
from ..deps import EVERYONE, audit, current_user, require_roles
from ..errors import ApiError
from ..models import AuditEvent, ReviewRound, User
from .alerts import parse_time

router = APIRouter(prefix="/api/audit-log", tags=["audit"])
VIEW = ("lead", "admin")
NOT_STATUS = "__not_status"
ADMIN_ALSO = ("Status change", "Group approved", "Group rejected")  # PUM 4.12.2 lists group approval in the admin view  # "All except status changes" (wireframe 38)
REFUSED = {"Audit change refused", "Access denied", "Activation refused", "Weights change refused", "Import refused"}


class DeniedIn(BaseModel):
    path: str = Field(max_length=200)


def _scope(user: User) -> str:
    # Senior Analyst / SOC Lead: status changes and review events (wireframe 37).
    # System Admin: configuration and sign-in events, plus status changes through the Event filter (wireframe 38,
    # PUM 4.12.2). Analysts' review decisions stay out of the admin view.
    return "review" if user.role == "lead" else "system"


def _scoped(user: User, stmt):
    if _scope(user) == "review":
        return stmt.where(AuditEvent.category == "review")
    return stmt.where(or_(AuditEvent.category == "system", AuditEvent.event.in_(ADMIN_ALSO)))


def _query(user: User, event: str | None, username: str | None, target: str | None, start, end):
    stmt = _scoped(user, select(AuditEvent))
    if event == NOT_STATUS:
        stmt = stmt.where(AuditEvent.event != "Status change")
    elif event:
        stmt = stmt.where(AuditEvent.event == event)
    if username:
        stmt = stmt.where(AuditEvent.username == username.lower())
    if target:
        stmt = stmt.where(func.lower(AuditEvent.target).like(f"%{target.strip().lower()}%"))
    if start:
        stmt = stmt.where(AuditEvent.time >= start)
    if end:
        stmt = stmt.where(AuditEvent.time < end)
    return stmt.order_by(AuditEvent.time.desc(), AuditEvent.id.desc())


def _rows(db: Session, user: User, events: list[AuditEvent]) -> list[dict]:
    open_rounds = {r.id: r.label for r in db.scalars(select(ReviewRound).where(ReviewRound.status == "Open"))}
    rows = []
    for e in events:
        detail = e.detail
        if e.round_id in open_rounds and e.user_id != user.id:
            detail = f"Hidden until round {open_rounds[e.round_id]} closes"  # blind round (B-SF-03)
        rows.append({"id": e.id, "time": iso(e.time), "event": e.event, "user": e.username, "target": e.target, "detail": detail,
                     "before": e.before, "after": e.after, "refused": e.event in REFUSED})
    return rows


@router.get("")
def read_log(page: int = Query(1, ge=1), page_size: int = Query(25, ge=5, le=100), event: str | None = None,
             user_filter: str | None = Query(None, alias="user"), target: str | None = None,
             start: str | None = Query(None, alias="from"), end: str | None = Query(None, alias="to"),
             user: User = Depends(require_roles(*VIEW)), db: Session = Depends(get_db)) -> dict:
    stmt = _query(user, event, user_filter, target, parse_time(start, "from"), parse_time(end, "to"))
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery()))
    events = list(db.scalars(stmt.offset((page - 1) * page_size).limit(page_size)))
    scope = _scope(user)
    names = [n for (n,) in db.execute(_scoped(user, select(AuditEvent.event)).distinct().order_by(AuditEvent.event))]
    users = [n for (n,) in db.execute(_scoped(user, select(AuditEvent.username)).distinct().order_by(AuditEvent.username))]
    return {"items": _rows(db, user, events), "page": page, "page_size": page_size, "total": total,
            "total_pages": max(1, -(-total // page_size)), "events": names, "users": users, "scope": scope,
            "per_day": per_day(db, parse_time(start, "from"), parse_time(end, "to")) if scope == "review" else None}


TYPE_OF = {"Status change": "Status change", "Review saved": "Classification", "Adjudication": "Classification",
           "Priority override set": "Priority or override", "Priority override removed": "Priority or override",
           "Model trained": "Model", "Model activated": "Model", "Model restored": "Model", "Activation refused": "Model",
           "Checkpoint created": "Model", "Signed in": "Sign-in", "Signed out": "Sign-in", "Sign-in failed": "Sign-in",
           "Sign-in refused": "Sign-in", "Account locked": "Sign-in", "Session expired": "Sign-in"}
TYPES = ("Status change", "Classification", "Priority or override", "Configuration", "Model", "Sign-in")


def per_day(db: Session, start, end) -> list[dict]:
    """Events per day stacked by type, all event types (wireframe 37). Counts only: no entry details."""
    stmt = select(func.date(AuditEvent.time), AuditEvent.event, func.count()).group_by(func.date(AuditEvent.time), AuditEvent.event)
    if start:
        stmt = stmt.where(AuditEvent.time >= start)
    if end:
        stmt = stmt.where(AuditEvent.time < end)
    days: dict[str, dict] = {}
    for day, event, n in db.execute(stmt):
        key = str(day)[:10]
        row = days.setdefault(key, {"day": key, **{t: 0 for t in TYPES}})
        row[TYPE_OF.get(event, "Configuration")] += n
    return [days[k] for k in sorted(days)][-14:]


def _cell(value) -> str:
    text = "" if value is None else str(value)
    return "'" + text if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text  # stop spreadsheet formula injection


@router.get("/export.csv")
def export_csv(event: str | None = None, user_filter: str | None = Query(None, alias="user"), target: str | None = None,
               start: str | None = Query(None, alias="from"), end: str | None = Query(None, alias="to"),
               user: User = Depends(require_roles(*VIEW)), db: Session = Depends(get_db)) -> Response:
    stmt = _query(user, event, user_filter, target, parse_time(start, "from"), parse_time(end, "to")).limit(10000)
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(["time_utc", "event", "user", "target", "before", "after", "detail"])
    for row in _rows(db, user, list(db.scalars(stmt))):
        writer.writerow([_cell(row[k]) for k in ("time", "event", "user", "target", "before", "after", "detail")])
    return Response(buffer.getvalue(), media_type="text/csv",
                    headers={"Content-Disposition": 'attachment; filename="audit-log.csv"'})


@router.post("/access-denied", status_code=204)
def record_access_denied(body: DeniedIn, user: User = Depends(require_roles(*EVERYONE)), db: Session = Depends(get_db)) -> Response:
    """The dashboard reports a page opened by URL that the role cannot use (wireframes 01 and 43)."""
    audit(db, "Access denied", user=user, target=body.path, detail=f"Page refused for role {user.role}")
    db.commit()
    return Response(status_code=204)


@router.api_route("/{entry_id}", methods=["PUT", "PATCH", "DELETE"])
def refuse_change(entry_id: int, request: Request, user: User = Depends(current_user), db: Session = Depends(get_db)):
    audit(db, "Audit change refused", user=user, target=f"Audit entry {entry_id}", detail=f"{request.method} refused")
    db.commit()
    raise ApiError(405, "append_only", "Audit entries cannot be edited or deleted.")
