"""First-time setup.

    python -m app.seed                 create the System Admin account (admin01) if no account exists
    python -m app.seed --accounts      create all four demo accounts (admin01, analyst01, analyst02, senior01)
                                       and nothing else: no alerts, no round. Every page starts empty
                                       ("No alerts yet"), so a demo can show the System Admin importing B1 and B2
                                       and opening round R1 live (README "Demo: start from an empty system")
    python -m app.seed --demo          also create analyst01, analyst02 and senior01, import the two sample
                                       EVE files (week file as B1, second file as B2) and open
                                       blind round R1 for B1. B2 stays unreviewed so it can be ranked by
                                       model v1 first (M6 demo; see README "Demo: from feedback to model v1")

Passwords: each new account gets a random temporary password, printed once here and never stored in
plain text; the user must set a new one at first sign-in. For local demos only, set TK_DEMO_PASSWORD
(at least 12 characters) in backend/.env to give every new demo account that password instead,
without forcing a change."""
from __future__ import annotations

import argparse
import hashlib
import os

from sqlalchemy import select

from .config import BACKEND_DIR, settings
from .db import SessionLocal, migrate
from .deps import audit
from .eve_import import run_import
from .models import ImportBatch, ReviewRound, User
from .routers.rounds import start_round
from .security import hash_password, password_problem, temporary_password

DEMO_USERS = [
    ("admin01", "Admin K", "admin"),
    ("analyst01", "Analyst A", "analyst"),
    ("analyst02", "Analyst B", "analyst"),
    ("senior01", "Lead S", "lead"),
]
SAMPLES = [("eve-sample-week.json", "B1"), ("eve-sample-b2.json", "B2")]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--accounts", action="store_true", help="add the four demo accounts only (no alerts)")
    parser.add_argument("--demo", action="store_true", help="add demo accounts, sample alerts and round R1")
    args = parser.parse_args()

    migrate()
    demo_password = os.environ.get("TK_DEMO_PASSWORD", "")
    if demo_password and password_problem(demo_password):
        raise SystemExit(f"TK_DEMO_PASSWORD: {password_problem(demo_password)}")

    with SessionLocal() as db:
        all_accounts = args.demo or args.accounts
        wanted = DEMO_USERS if all_accounts else DEMO_USERS[:1]
        if not all_accounts and db.scalar(select(User).limit(1)):
            print("Accounts already exist; nothing to do.")
            return
        created = []
        for username, name, role in wanted:
            if db.scalar(select(User).where(User.username == username)):
                continue
            password = demo_password or temporary_password()
            db.add(User(username=username, display_name=name, role=role, password_hash=hash_password(password),
                        must_change_password=not demo_password))
            audit(db, "User created", username="System", target=username, detail=f"Created by setup · role {role}")
            created.append((username, role, password))
        db.commit()

        if args.demo:
            admin = db.scalar(select(User).where(User.username == "admin01"))
            for file_name, batch in SAMPLES:
                content = (BACKEND_DIR / "sample_data" / file_name).read_bytes()
                if db.scalar(select(ImportBatch).where(ImportBatch.sha256 == hashlib.sha256(content).hexdigest())):
                    continue
                result = run_import(db, user=admin, file_name=file_name, content=content, batch_label=batch,
                                    source="Sample data · CIC-IDS2017-style alerts")
                audit(db, "EVE import", user=admin, target=f"Import #{result.id}",
                      detail=f"{file_name} · {result.imported} imported · {result.rejected} rejected · {result.duplicates} duplicates")
                print(f"Imported {file_name}: {result.imported} alerts, {result.rejected} rejected, "
                      f"{result.duplicates} duplicates, {result.non_alert} non-alert skipped")
            db.commit()
            if not db.scalar(select(ReviewRound).where(ReviewRound.batch_label == "B1")):
                r = start_round(db, admin, "B1")
                print(f"Opened blind round R1 for batch B1 (double-review seed {r.sample_seed}).")

    if args.accounts and not args.demo:
        print("No alerts imported. Sign in as admin01 and use Data Import to add B1 and B2, then open a round.")
    if created:
        print("\nNew accounts (passwords are shown only now):")
        for username, role, password in created:
            note = "" if demo_password else "  (must change at first sign-in)"
            print(f"  {username:<10} {role:<8} {'<TK_DEMO_PASSWORD>' if demo_password else password}{note}")
    print(f"\nDatabase: {settings.database_url.split('@')[-1]}")


if __name__ == "__main__":
    main()
