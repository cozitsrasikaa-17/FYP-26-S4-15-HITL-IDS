"""Accounts from environment variables, for Docker and hosted (Vercel) deployments where nobody can read a
console. On every start, each TRIAGEKITE_<ROLE>_PASSWORD that is set creates that account if it does not exist
yet. An existing account keeps its stored password: changing the variable later does not reset it.

    TRIAGEKITE_ADMIN_USERNAME   (default admin)    TRIAGEKITE_ADMIN_PASSWORD     System Admin
    TRIAGEKITE_LEAD_USERNAME    (default lead)     TRIAGEKITE_LEAD_PASSWORD      Senior Analyst / SOC Lead
    TRIAGEKITE_ANALYST_USERNAME (default analyst)  TRIAGEKITE_ANALYST_PASSWORD   Security Analyst

The operator chose these passwords, so they are not forced to change at first sign-in. Every user can still
change their own password, and the admin can create more accounts in Users and Roles (with temporary passwords)."""
from __future__ import annotations

import os
import re

from sqlalchemy import select
from sqlalchemy.orm import Session

from .deps import audit
from .models import User
from .security import hash_password, password_problem

ROLES = {"admin": ("ADMIN", "System Admin"), "lead": ("LEAD", "SOC Lead"), "analyst": ("ANALYST", "Security Analyst")}
USERNAME = re.compile(r"[a-z0-9][a-z0-9_.-]{2,31}")


def env_accounts() -> list[tuple[str, str, str, str]]:
    """(username, display name, role, password) for each role whose password variable is set."""
    found = []
    for role, (key, name) in ROLES.items():
        password = os.environ.get(f"TRIAGEKITE_{key}_PASSWORD", "")
        if not password:
            continue
        username = os.environ.get(f"TRIAGEKITE_{key}_USERNAME", role).strip().lower()
        if not USERNAME.fullmatch(username):
            raise RuntimeError(f"TRIAGEKITE_{key}_USERNAME: use 3–32 lowercase letters, digits, dot, dash or underscore.")
        problem = password_problem(password, username=username)
        if problem:
            raise RuntimeError(f"TRIAGEKITE_{key}_PASSWORD: {problem}")
        found.append((username, name, role, password))
    return found


def bootstrap_accounts(db: Session) -> list[str]:
    created = []
    for username, name, role, password in env_accounts():
        if db.scalar(select(User.id).where(User.username == username)):
            continue
        db.add(User(username=username, display_name=name, role=role, password_hash=hash_password(password),
                    must_change_password=False))
        audit(db, "User created", username="System", target=username,
              detail=f"Created from environment variables · role {role}")
        created.append(username)
    db.commit()
    return created
