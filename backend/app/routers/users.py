"""Users and Roles (A-AC-02, A07-FR03, A07-FR05). Accounts are never deleted."""
from __future__ import annotations

import re

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..db import get_db, iso, utcnow
from ..deps import ADMIN, audit, end_session, require_roles
from ..errors import ApiError
from ..config import settings
from ..models import ROLES, AuditEvent, Feedback, User, UserSession
from ..security import hash_password, password_problem, temporary_password

router = APIRouter(prefix="/api/users", tags=["users"])
USERNAME = re.compile(r"^[a-z0-9][a-z0-9._-]{2,31}$")
ROLE_LABELS = {"analyst": "Security Analyst", "lead": "Senior Analyst / SOC Lead", "admin": "System Admin"}


class CreateUserIn(BaseModel):
    username: str = Field(max_length=64)
    display_name: str = Field(min_length=1, max_length=120)
    role: str
    temporary_password: str | None = Field(default=None, max_length=256)


class RoleIn(BaseModel):
    role: str


def _row(user: User, decisions: int = 0) -> dict:
    return {
        "username": user.username, "display_name": user.display_name, "role": user.role,
        "status": "Locked" if user.status == "Active" and user.locked_until and user.locked_until > utcnow() else user.status,
        "must_change_password": user.must_change_password, "last_sign_in_at": iso(user.last_sign_in_at),
        "created_at": iso(user.created_at), "decisions": decisions,
    }


def _get(db: Session, username: str) -> User:
    user = db.scalar(select(User).where(User.username == username.lower()))
    if user is None:
        raise ApiError(404, "not_found", "No such user.")
    return user


def _end_sessions(db: Session, user: User, reason: str) -> None:
    for s in db.scalars(select(UserSession).where(UserSession.user_id == user.id, UserSession.ended_at.is_(None))):
        end_session(db, s, reason)


def _keeps_an_admin(db: Session, losing: User) -> bool:
    others = db.scalar(select(func.count()).select_from(User).where(
        User.role == "admin", User.status == "Active", User.id != losing.id))
    return bool(others)


@router.get("")
def list_users(_admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> dict:
    counts = dict(db.execute(select(Feedback.analyst_id, func.count()).group_by(Feedback.analyst_id)).all())
    users = db.scalars(select(User).order_by(User.username)).all()
    deactivated = dict(db.execute(select(AuditEvent.target, func.max(AuditEvent.time))
                                  .where(AuditEvent.event == "User deactivated").group_by(AuditEvent.target)).all())
    rows = []
    for u in users:
        row = _row(u, counts.get(u.id, 0))
        row["deactivated_at"] = iso(deactivated.get(u.username)) if u.status == "Deactivated" else None
        rows.append(row)
    return {"items": rows, "roles": ROLE_LABELS, "min_password_length": settings.security["min_password_length"]}


@router.post("", status_code=201)
def create_user(body: CreateUserIn, admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> dict:
    username = body.username.strip().lower()
    if not USERNAME.match(username):
        raise ApiError(400, "invalid_username", "Use 3–32 characters: lower-case letters, digits, dot, dash or underscore.")
    if body.role not in ROLES:
        raise ApiError(400, "invalid_role", "Choose Security Analyst, Senior Analyst / SOC Lead or System Admin.")
    if db.scalar(select(User).where(User.username == username)):
        raise ApiError(409, "duplicate_username", f"The username {username} already exists. Choose another username.")
    password = body.temporary_password or temporary_password()
    problem = password_problem(password, username=username)
    if problem:
        raise ApiError(400, "weak_password", problem)
    user = User(username=username, display_name=body.display_name.strip(), role=body.role,
                password_hash=hash_password(password), must_change_password=True)
    db.add(user)
    audit(db, "User created", user=admin, target=username, after=ROLE_LABELS[body.role], detail=f"Role {ROLE_LABELS[body.role]} · must set a new password at first sign-in")
    db.commit()
    # The temporary password is returned once and never stored or logged in plain text.
    return {"user": _row(user), "temporary_password": password}


@router.patch("/{username}/role")
def change_role(username: str, body: RoleIn, admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> dict:
    user = _get(db, username)
    if body.role not in ROLES:
        raise ApiError(400, "invalid_role", "Unsupported role.")
    if user.role == "admin" and body.role != "admin" and not _keeps_an_admin(db, user):
        raise ApiError(409, "last_admin", "At least one active System Admin must remain.")
    before = user.role
    user.role = body.role
    audit(db, "Role changed", user=admin, target=user.username, before=ROLE_LABELS[before], after=ROLE_LABELS[body.role],
          detail=f"{ROLE_LABELS[before]} → {ROLE_LABELS[body.role]}")
    db.commit()
    return _row(user)


@router.post("/{username}/deactivate")
def deactivate(username: str, admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> dict:
    user = _get(db, username)
    if user.id == admin.id:
        raise ApiError(409, "self_deactivate", "You cannot deactivate your own account.")
    if user.role == "admin" and not _keeps_an_admin(db, user):
        raise ApiError(409, "last_admin", "At least one active System Admin must remain.")
    if user.status != "Active":
        raise ApiError(409, "already_deactivated", "The account is already deactivated.")
    user.status = "Deactivated"
    _end_sessions(db, user, "deactivated")
    audit(db, "User deactivated", user=admin, target=user.username, before="Active", after="Deactivated", detail="Past decisions stay attributed to this account")
    db.commit()
    return _row(user)


@router.post("/{username}/reactivate")
def reactivate(username: str, admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> dict:
    user = _get(db, username)
    if user.status == "Active":
        raise ApiError(409, "already_active", "The account is already active.")
    user.status = "Active"
    user.failed_attempts, user.locked_until = 0, None
    audit(db, "User reactivated", user=admin, target=user.username, before="Deactivated", after="Active")
    db.commit()
    return _row(user)


@router.post("/{username}/reset-password")
def reset_password(username: str, admin: User = Depends(require_roles(*ADMIN)), db: Session = Depends(get_db)) -> dict:
    """Issue a new temporary password (for a forgotten password or a lockout)."""
    user = _get(db, username)
    password = temporary_password()
    user.password_hash = hash_password(password)
    user.must_change_password = True
    user.failed_attempts, user.locked_until = 0, None
    _end_sessions(db, user, "password_reset")
    audit(db, "Password reset", user=admin, target=user.username, detail="Temporary password issued; must change at next sign-in")
    db.commit()
    return {"user": _row(user), "temporary_password": password}
