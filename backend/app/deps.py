"""Request dependencies: who is signed in, what they may do, and the audit trail."""
from __future__ import annotations

import secrets
from datetime import timedelta

import jwt
from fastapi import Depends, Request
from sqlalchemy.orm import Session

from .config import settings
from .db import get_db, utcnow
from .errors import ApiError
from .models import AuditEvent, User, UserSession
from .security import CSRF_HEADER, SESSION_COOKIE

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
REVIEW_EVENTS = {"Status change", "Review saved", "Adjudication", "Priority override set", "Priority override removed",
                 "Assigned", "Reassigned", "Group approved", "Group rejected", "Feedback flagged", "Flag cleared",
                 "Flag kept excluded"}


def audit(db: Session, event: str, *, user: User | None = None, username: str | None = None,
          target: str | None = None, detail: str | None = None, round_id: int | None = None,
          before: str | None = None, after: str | None = None) -> None:
    """Append an audit entry (NFR-SEC-04). The caller commits it with the change it describes."""
    db.add(AuditEvent(
        category="review" if event in REVIEW_EVENTS else "system",
        event=event,
        user_id=user.id if user else None,
        username=(user.username if user else (username or "System"))[:64],
        target=target[:120] if target else None,
        detail=detail,
        round_id=round_id,
        before=str(before)[:120] if before is not None else None,
        after=str(after)[:120] if after is not None else None,
    ))


def end_session(db: Session, session: UserSession, reason: str) -> None:
    if session.ended_at is None:
        session.ended_at = utcnow()
        session.end_reason = reason


def _resolve_session(request: Request, db: Session) -> UserSession:
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        raise ApiError(401, "not_signed_in", "Sign in to continue.")
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=["HS256"], options={"require": ["sub", "sid", "exp"]})
    except jwt.ExpiredSignatureError:
        raise ApiError(401, "session_expired", "Your session has ended. Sign in again.") from None
    except jwt.PyJWTError:
        raise ApiError(401, "not_signed_in", "Sign in to continue.") from None

    session = db.get(UserSession, payload["sid"])
    if session is None or str(session.user_id) != payload["sub"] or session.ended_at is not None:
        raise ApiError(401, "session_expired", "Your session has ended. Sign in again.")

    user = session.user
    now = utcnow()
    if user.status != "Active":
        end_session(db, session, "deactivated")
        db.commit()
        raise ApiError(401, "account_deactivated", "This account has been deactivated.")
    if now - session.last_activity_at > timedelta(minutes=settings.security["idle_timeout_minutes"]):
        end_session(db, session, "idle_timeout")
        audit(db, "Session expired", user=user, detail=f"Idle for {settings.security['idle_timeout_minutes']} minutes")
        db.commit()
        raise ApiError(401, "session_expired", "You were idle for 30 minutes, so your session has ended. Sign in again.")

    if request.method not in SAFE_METHODS:
        sent = request.headers.get(CSRF_HEADER, "")
        if not secrets.compare_digest(sent, session.csrf_token):
            raise ApiError(403, "csrf_failed", "The request could not be verified. Reload the page and try again.")

    if now - session.last_activity_at > timedelta(seconds=30):
        session.last_activity_at = now
        db.commit()
    return session


def current_session(request: Request, db: Session = Depends(get_db)) -> UserSession:
    return _resolve_session(request, db)


def current_user_any(session: UserSession = Depends(current_session)) -> User:
    """Signed in, even if the password must still be changed (used by /me, logout, change password)."""
    return session.user


def current_user(session: UserSession = Depends(current_session)) -> User:
    user = session.user
    if user.must_change_password:
        raise ApiError(403, "password_change_required", "Set a new password before continuing.")
    return user


def require_roles(*roles: str):
    def dependency(request: Request, user: User = Depends(current_user), db: Session = Depends(get_db)) -> User:
        if user.role not in roles:
            audit(db, "Access denied", user=user, target=request.url.path[:120], detail=f"{request.method} refused for role {user.role}")
            db.commit()
            raise ApiError(403, "access_denied", "Your role cannot use this function.")
        return user
    return dependency


ANALYSTS = ("analyst", "lead")
LEAD = ("lead",)
ADMIN = ("admin",)
EVERYONE = ("analyst", "lead", "admin")
