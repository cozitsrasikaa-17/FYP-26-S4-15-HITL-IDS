"""Password hashing (Argon2id, NFR-SEC-01) and session tokens (JWT in an HttpOnly cookie)."""
from __future__ import annotations

import secrets
from datetime import datetime, timedelta

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError, VerifyMismatchError

from .config import settings
from .db import utcnow

SESSION_COOKIE = "tk_session"
CSRF_COOKIE = "tk_csrf"
CSRF_HEADER = "X-CSRF-Token"

_EPOCH = datetime(1970, 1, 1)
_hasher = PasswordHasher()  # argon2-cffi defaults to Argon2id
_DUMMY_HASH = _hasher.hash(secrets.token_urlsafe(16))


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str | None, password: str) -> bool:
    """Constant-ish time: an unknown user still costs one Argon2 verification."""
    try:
        return _hasher.verify(password_hash or _DUMMY_HASH, password) and password_hash is not None
    except (VerifyMismatchError, VerificationError, InvalidHashError):
        return False


def password_problem(password: str, *, username: str | None = None) -> str | None:
    minimum = settings.security["min_password_length"]
    if len(password) < minimum:
        return f"Use at least {minimum} characters."
    if len(password) > 256:
        return "Use at most 256 characters."
    if username and password.strip().lower() == username.lower():
        return "The password cannot be the same as the username."
    return None


def temporary_password() -> str:
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"
    return "".join(secrets.choice(alphabet) for _ in range(16))


def new_session_token(session_id: str, user_id: int) -> str:
    now = utcnow()
    payload = {
        "sub": str(user_id),
        "sid": session_id,
        "iat": int((now - _EPOCH).total_seconds()),
        "exp": int((now + timedelta(hours=settings.security["absolute_session_hours"]) - _EPOCH).total_seconds()),
    }
    return jwt.encode(payload, settings.secret_key, algorithm="HS256")


def read_session_token(token: str) -> dict | None:
    try:
        return jwt.decode(token, settings.secret_key, algorithms=["HS256"], options={"require": ["sub", "sid", "exp"]})
    except jwt.PyJWTError:
        return None

