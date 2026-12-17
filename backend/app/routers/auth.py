"""Sign-in, sign-out, current user and password change (A-AC-01, NFR-SEC-01, NFR-SEC-05)."""
from __future__ import annotations

import json
import secrets
from datetime import timedelta
from functools import lru_cache
from zoneinfo import available_timezones as _zones

from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import outliers
from ..config import settings
from ..db import get_db, iso, utcnow
from ..deps import audit, current_session, current_user_any, end_session
from ..errors import ApiError
from ..models import User, UserSession
from ..security import (CSRF_COOKIE, SESSION_COOKIE, hash_password, new_session_token, password_problem,
                        verify_password)

router = APIRouter(prefix="/api/auth", tags=["auth"])


class LoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=256)


@lru_cache(maxsize=1)
def available_timezones() -> frozenset[str]:
    return frozenset(_zones())


DATE_FORMATS = ("DD MMM YYYY", "YYYY-MM-DD", "DD/MM/YYYY", "MM/DD/YYYY")
ROWS_PER_PAGE = (10, 25, 50, 100)
DEFAULT_PREFERENCES = {"timezone": "UTC", "rows_per_page": 25, "date_format": "DD MMM YYYY"}


class PreferencesIn(BaseModel):
    timezone: str = Field(max_length=64)
    rows_per_page: int
    date_format: str


def preferences_of(user: User) -> dict:
    try:
        stored = json.loads(user.preferences or "{}")
    except ValueError:
        stored = {}
    return {**DEFAULT_PREFERENCES, **{k: v for k, v in stored.items() if k in DEFAULT_PREFERENCES}}


class PasswordIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=256)
    new_password: str = Field(min_length=1, max_length=256)


def security_settings() -> dict:
    s = settings.security
    return {
        "idle_timeout_minutes": s["idle_timeout_minutes"],
        "lockout_failures": s["lockout_failures"],
        "lockout_minutes": s["lockout_minutes"],
        "min_password_length": s["min_password_length"],
    }


def user_payload(user: User, session: UserSession | None = None) -> dict:
    return {
        "username": user.username,
        "display_name": user.display_name,
        "role": user.role,
        "must_change_password": user.must_change_password,
        "last_sign_in_at": iso(user.last_sign_in_at),
        "csrf_token": session.csrf_token if session else None,
        "security": security_settings(),
        "preferences": preferences_of(user),
        "outlier_rule": outliers.rule(),  # P-29, for the activity charts drawn in the browser
    }


def _set_cookies(response: Response, token: str, csrf: str) -> None:
    max_age = settings.security["absolute_session_hours"] * 3600
    response.set_cookie(SESSION_COOKIE, token, max_age=max_age, httponly=True, secure=settings.cookie_secure,
                        samesite="strict", path="/api")
    response.set_cookie(CSRF_COOKIE, csrf, max_age=max_age, httponly=False, secure=settings.cookie_secure,
                        samesite="strict", path="/")


def _clear_cookies(response: Response) -> None:
    response.delete_cookie(SESSION_COOKIE, path="/api")
    response.delete_cookie(CSRF_COOKIE, path="/")


@router.get("/settings")
def public_settings() -> dict:
    """Shown on the login page and in Preferences (fixed values, P-23 to P-25)."""
    return security_settings()


@router.post("/login")
def login(body: LoginIn, response: Response, db: Session = Depends(get_db)) -> dict:
    username = body.username.strip().lower()
    user = db.scalar(select(User).where(User.username == username))
    now = utcnow()
    limit, minutes = settings.security["lockout_failures"], settings.security["lockout_minutes"]

    if user is not None and user.locked_until and user.locked_until > now:
        audit(db, "Sign-in refused", user=user, detail="Account is locked")
        db.commit()
        retry = int((user.locked_until - now).total_seconds()) + 1
        raise ApiError(403, "account_locked", f"Account locked after {limit} failed sign-ins.", retry_after_seconds=retry)

    password_ok = verify_password(user.password_hash if user else None, body.password)
    if user is None or not password_ok or user.status != "Active":
        if user is not None and user.status == "Active":
            user.failed_attempts += 1
            if user.failed_attempts >= limit:
                user.failed_attempts = 0
                user.locked_until = now + timedelta(minutes=minutes)
                audit(db, "Account locked", user=user, target=user.username, before="Active", after=f"Locked {minutes} min", detail=f"{limit} consecutive failed sign-ins · locked for {minutes} minutes")
                db.commit()
                raise ApiError(403, "account_locked", f"Account locked after {limit} failed sign-ins.",
                               retry_after_seconds=minutes * 60)
        reason = "Deactivated account" if user is not None and user.status != "Active" and password_ok else "Wrong username or password"
        audit(db, "Sign-in failed", user=user, username=username, detail=reason)
        db.commit()
        raise ApiError(401, "invalid_credentials", "Incorrect username or password.")

    user.failed_attempts = 0
    user.locked_until = None
    user.last_sign_in_at = now
    session = UserSession(id=secrets.token_urlsafe(24), user_id=user.id, csrf_token=secrets.token_urlsafe(24),
                          created_at=now, last_activity_at=now)
    db.add(session)
    audit(db, "Signed in", user=user)
    db.commit()
    _set_cookies(response, new_session_token(session.id, user.id), session.csrf_token)
    return user_payload(user, session)


@router.post("/logout")
def logout(response: Response, request: Request, db: Session = Depends(get_db)) -> dict:
    try:
        session = current_session(request, db)  # also checks the CSRF token, as for every other change
    except ApiError as refused:
        if refused.code == "csrf_failed":
            raise  # another site cannot sign a user out, and the session must not look ended when it is not
        _clear_cookies(response)  # already signed out or expired
        return {"signed_out": True}
    end_session(db, session, "signed_out")
    audit(db, "Signed out", user=session.user, detail=request.headers.get("X-Signout-Reason", "")[:60] or None)
    db.commit()
    _clear_cookies(response)
    return {"signed_out": True}


@router.get("/session")
def session_state(request: Request, db: Session = Depends(get_db)) -> dict:
    """Like /me, but answers 200 when nobody is signed in, so the dashboard can check quietly on load."""
    if not request.cookies.get(SESSION_COOKIE):
        return {"user": None, "reason": None}
    try:
        session = current_session(request, db)
    except ApiError as ended:
        return {"user": None, "reason": ended.code}
    return {"user": user_payload(session.user, session), "reason": None}


@router.get("/me")
def me(session: UserSession = Depends(current_session)) -> dict:
    return user_payload(session.user, session)


@router.post("/password")
def change_password(body: PasswordIn, session: UserSession = Depends(current_session),
                    _user: User = Depends(current_user_any), db: Session = Depends(get_db)) -> dict:
    user = session.user
    if not verify_password(user.password_hash, body.current_password):
        raise ApiError(400, "wrong_password", "The current password is incorrect.")
    problem = password_problem(body.new_password, username=user.username)
    if problem:
        raise ApiError(400, "weak_password", problem)
    if body.new_password == body.current_password:
        raise ApiError(400, "same_password", "Choose a password different from the current one.")
    user.password_hash = hash_password(body.new_password)
    user.must_change_password = False
    user.password_changed_at = utcnow()
    for other in db.scalars(select(UserSession).where(UserSession.user_id == user.id, UserSession.id != session.id,
                                                      UserSession.ended_at.is_(None))):
        end_session(db, other, "password_changed")
    audit(db, "Password changed", user=user)
    db.commit()
    return user_payload(user, session)


@router.put("/preferences")
def save_preferences(body: PreferencesIn, session: UserSession = Depends(current_session),
                     _user: User = Depends(current_user_any), db: Session = Depends(get_db)) -> dict:
    """Personal display options (wireframe 54). Security values stay fixed (P-23 to P-25)."""
    if body.timezone != "UTC" and body.timezone not in available_timezones():
        raise ApiError(400, "invalid_timezone", "Choose a time zone from the list.")
    if body.rows_per_page not in ROWS_PER_PAGE:
        raise ApiError(400, "invalid_rows", f"Rows per page must be one of {', '.join(map(str, ROWS_PER_PAGE))}.")
    if body.date_format not in DATE_FORMATS:
        raise ApiError(400, "invalid_date_format", "Choose a date format from the list.")
    user = session.user
    user.preferences = json.dumps(body.model_dump())
    db.commit()
    return user_payload(user, session)


@router.get("/options")
def preference_options() -> dict:
    zones = sorted(available_timezones() - {"UTC"})
    return {"timezones": ["UTC", *zones], "rows_per_page": list(ROWS_PER_PAGE), "date_formats": list(DATE_FORMATS)}
