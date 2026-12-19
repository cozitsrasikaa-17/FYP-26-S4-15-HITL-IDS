"""`python -m app.seed --accounts` gives an empty system with all four demo accounts (demo from "No alerts yet")."""
import os
import sqlite3
import subprocess
import sys
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]


def run_seed(db_path: Path, *args: str) -> str:
    env = {**os.environ, "DATABASE_URL": f"sqlite:///{db_path}", "TK_DEMO_PASSWORD": "Seed-Test-Pass-2026"}
    done = subprocess.run([sys.executable, "-m", "app.seed", *args], cwd=BACKEND, env=env,
                          capture_output=True, text=True, timeout=120)
    assert done.returncode == 0, done.stderr
    return done.stdout


def test_seed_accounts_only_creates_four_accounts_and_no_alerts(tmp_path):
    db = tmp_path / "empty.db"
    out = run_seed(db, "--accounts")
    assert "No alerts imported" in out
    with sqlite3.connect(db) as con:
        users = dict(con.execute("SELECT username, role FROM users").fetchall())
        assert users == {"admin01": "admin", "analyst01": "analyst", "analyst02": "analyst", "senior01": "lead"}
        assert con.execute("SELECT must_change_password FROM users").fetchall() == [(0,)] * 4
        for table in ("alerts", "imports", "review_rounds", "feedback"):
            assert con.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0] == 0, table

    # Running it again changes nothing.
    run_seed(db, "--accounts")
    with sqlite3.connect(db) as con:
        assert con.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 4
        assert con.execute("SELECT COUNT(*) FROM alerts").fetchone()[0] == 0
