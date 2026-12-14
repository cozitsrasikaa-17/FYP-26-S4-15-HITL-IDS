import hashlib
import os
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import Annotated, Literal
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, SecretStr

from database import connect_db

COOKIE = "triagekite_session"
MAX_ATTEMPTS = 5
LOCK_TIME = timedelta(minutes=15)
USERNAME_PATTERN = re.compile(r"[a-z0-9][a-z0-9_.-]{0,63}")
router = APIRouter(prefix="/api/auth")
dummy_salt = secrets.token_bytes(16)


class Credentials(BaseModel):
    username: str
    password: SecretStr


def password_digest(password, salt):
    return hashlib.scrypt(password.encode(), salt=salt, n=2**15, r=8, p=1, maxmem=64 * 1024**2)


def token_digest(token):
    return hashlib.sha256(token.encode()).digest()


def init_auth(db):
    db.execute("""
        CREATE TABLE IF NOT EXISTS live_users (
            username TEXT PRIMARY KEY,
            role TEXT NOT NULL CHECK (role IN ('admin', 'lead', 'analyst')),
            salt BYTEA NOT NULL,
            password_hash BYTEA NOT NULL,
            failed_attempts INTEGER NOT NULL DEFAULT 0,
            locked_until TIMESTAMPTZ
        );
        ALTER TABLE live_users
            ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'UTC',
            ADD COLUMN IF NOT EXISTS feedback_rows INTEGER NOT NULL DEFAULT 50;
        CREATE TABLE IF NOT EXISTS live_sessions (
            token_hash BYTEA PRIMARY KEY,
            username TEXT NOT NULL REFERENCES live_users(username) ON DELETE CASCADE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            last_seen TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS live_signin_events (
            id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            username TEXT REFERENCES live_users(username) ON DELETE SET NULL,
            outcome TEXT NOT NULL,
            recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
        """)


def bootstrap_accounts(db):
    for role in ("admin", "lead", "analyst"):
        prefix = f"TRIAGEKITE_{role.upper()}_"
        password = os.getenv(prefix + "PASSWORD")
        username = os.getenv(prefix + "USERNAME", role).strip().lower()
        if not password:
            continue
        if not USERNAME_PATTERN.fullmatch(username) or not 12 <= len(password) <= 256:
            raise RuntimeError(f"Set a valid {prefix}USERNAME and a {prefix}PASSWORD between 12 and 256 characters")
        if db.execute("SELECT 1 FROM live_users WHERE username = %s", (username,)).fetchone():
            continue
        salt = secrets.token_bytes(16)
        db.execute(
            """INSERT INTO live_users (username, role, salt, password_hash)
               VALUES (%s, %s, %s, %s) ON CONFLICT (username) DO NOTHING""",
            (username, role, salt, password_digest(password, salt)),
        )


def secure_cookie(request):
    return (request.url.scheme == "https" or os.getenv("TRIAGEKITE_COOKIE_SECURE") == "1"
            or os.getenv("VERCEL_ENV") in ("production", "preview"))


def verify_origin(request):
    origin = request.headers.get("origin")
    if origin:
        try:
            parsed = urlsplit(origin)
            frontend = os.getenv("TRIAGEKITE_FRONTEND_ORIGIN", "").rstrip("/")
            if frontend:
                permitted = parsed.scheme == "https" and origin == frontend
            else:
                permitted = parsed.scheme in ("http", "https") and parsed.netloc.lower() == request.url.netloc.lower()
        except ValueError:
            permitted = False
        if not permitted:
            raise HTTPException(403, "Request origin is not allowed")


def current_user(request: Request):
    if request.method not in ("GET", "HEAD", "OPTIONS"):
        verify_origin(request)
    token = request.cookies.get(COOKIE)
    if token and len(token) <= 128:
        with connect_db() as db:
            user = db.execute(
                """UPDATE live_sessions AS s SET last_seen = now()
                   FROM live_users AS u
                   WHERE s.username = u.username AND s.token_hash = %s
                     AND s.last_seen > now() - INTERVAL '30 minutes'
                     AND s.created_at > now() - INTERVAL '12 hours'
                   RETURNING u.username, u.role, u.timezone, u.feedback_rows""",
                (token_digest(token),),
            ).fetchone()
            if user:
                return user
    raise HTTPException(401, "Sign in to access live data")


CurrentUser = Annotated[dict, Depends(current_user)]


def import_user(user: CurrentUser):
    if user["role"] != "admin":
        raise HTTPException(403, "Only a System Admin can import live alerts")
    return user


def report_user(user: CurrentUser):
    if user["role"] not in ("lead", "admin"):
        raise HTTPException(403, "Only a SOC Lead or System Admin can run the live report")
    return user


@router.post("/login")
def login(credentials: Credentials, request: Request, response: Response):
    verify_origin(request)
    username = credentials.username.strip().lower()
    password = credentials.password.get_secret_value()
    if not USERNAME_PATTERN.fullmatch(username) or not 1 <= len(password) <= 256:
        raise HTTPException(401, "Incorrect username or password")
    try:
        password.encode("utf-8")
    except UnicodeEncodeError:
        raise HTTPException(401, "Incorrect username or password") from None

    token = None
    now = datetime.now(timezone.utc)
    with connect_db() as db:
        user = db.execute("SELECT * FROM live_users WHERE username = %s FOR UPDATE", (username,)).fetchone()
        if user and user["locked_until"] and user["locked_until"] > now:
            raise HTTPException(429, "Account locked after five failed sign-ins. Try again later.",
                                headers={"Retry-After": str(int((user["locked_until"] - now).total_seconds()) + 1)})

        candidate = password_digest(password, user["salt"] if user else dummy_salt)
        if user and secrets.compare_digest(candidate, user["password_hash"]):
            token = secrets.token_urlsafe(32)
            db.execute("UPDATE live_users SET failed_attempts = 0, locked_until = NULL WHERE username = %s", (username,))
            db.execute("DELETE FROM live_sessions WHERE last_seen <= now() - INTERVAL '30 minutes' OR created_at <= now() - INTERVAL '12 hours'")
            previous_token = request.cookies.get(COOKIE)
            if previous_token:
                db.execute("DELETE FROM live_sessions WHERE token_hash = %s", (token_digest(previous_token),))
            db.execute("INSERT INTO live_sessions (token_hash, username) VALUES (%s, %s)", (token_digest(token), username))
            outcome = "success"
        else:
            outcome = "incorrect"
            if user:
                failures = (0 if user["locked_until"] else user["failed_attempts"]) + 1
                lock_until = now + LOCK_TIME if failures >= MAX_ATTEMPTS else None
                db.execute("UPDATE live_users SET failed_attempts = %s, locked_until = %s WHERE username = %s", (failures, lock_until, username))
                if lock_until:
                    outcome = "locked"
        db.execute("INSERT INTO live_signin_events (username, outcome) VALUES (%s, %s)", (username if user else None, outcome))

    if outcome == "locked":
        raise HTTPException(429, "Account locked after five failed sign-ins. Try again later.", headers={"Retry-After": "900"})
    if not token:
        raise HTTPException(401, "Incorrect username or password")
    response.set_cookie(COOKIE, token, httponly=True, samesite="lax", secure=secure_cookie(request))
    return {"username": username, "role": user["role"]}


@router.get("/me")
def session(user: CurrentUser):
    return user


class Preferences(BaseModel):
    timezone: str
    feedback_rows: Literal[5, 10, 25, 50]


@router.put("/preferences")
def preferences(user: CurrentUser, settings: Preferences):
    with connect_db() as db:
        if not re.fullmatch(r"[a-zA-Z0-9_+./-]{1,100}", settings.timezone) or not db.execute(
            "SELECT 1 FROM pg_timezone_names WHERE name = %s", (settings.timezone,)
        ).fetchone():
            raise HTTPException(422, "Choose a recognised time zone")
        db.execute("UPDATE live_users SET timezone = %s, feedback_rows = %s WHERE username = %s",
                   (settings.timezone, settings.feedback_rows, user["username"]))
    return settings


@router.post("/logout")
def logout(request: Request, response: Response):
    verify_origin(request)
    token = request.cookies.get(COOKIE)
    if token and len(token) <= 128:
        with connect_db() as db:
            db.execute("DELETE FROM live_sessions WHERE token_hash = %s", (token_digest(token),))
    response.delete_cookie(COOKIE, httponly=True, samesite="lax", secure=secure_cookie(request))
    return {"signed_out": True}
