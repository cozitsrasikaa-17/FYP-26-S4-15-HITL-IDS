import os
import tempfile
from pathlib import Path

_tmp = Path(tempfile.mkdtemp(prefix="tk-test-"))
os.environ.setdefault("DATABASE_URL", f"sqlite:///{(_tmp / 'test.db').as_posix()}")
os.environ["TK_SECRET_KEY"] = "test-secret-key-not-for-production"
os.environ["TK_AUTO_MIGRATE"] = "0"
os.environ["TK_MODELS_DIR"] = str(_tmp / "models")
os.environ.pop("TK_DEMO_PASSWORD", None)

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.db import Base, SessionLocal, engine, migrate  # noqa: E402
from app.main import app  # noqa: E402
from app.models import User  # noqa: E402
from app.security import hash_password  # noqa: E402

PASSWORD = "correct-horse-battery"


def _reset_database() -> None:
    with engine.begin() as conn:
        if engine.dialect.name == "postgresql":
            conn.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public;"))
        else:
            conn.execute(text("PRAGMA foreign_keys=OFF"))
            for table in list(Base.metadata.sorted_tables) + [type("T", (), {"name": "alembic_version"})]:
                conn.execute(text(f'DROP TABLE IF EXISTS "{table.name}"'))
    migrate()


@pytest.fixture(autouse=True)
def fresh_db():
    _reset_database()
    with SessionLocal() as db:
        for username, role in (("admin01", "admin"), ("analyst01", "analyst"), ("analyst02", "analyst"), ("senior01", "lead")):
            db.add(User(username=username, display_name=username, role=role, password_hash=hash_password(PASSWORD),
                        must_change_password=False))
        db.commit()
    yield


class Api:
    """A signed-in browser: keeps cookies and sends the CSRF header like the dashboard does."""

    def __init__(self, username: str | None = None, password: str = PASSWORD):
        self.client = TestClient(app)
        self.csrf = ""
        if username:
            response = self.login(username, password)
            assert response.status_code == 200, response.text

    def login(self, username, password=PASSWORD):
        response = self.client.post("/api/auth/login", json={"username": username, "password": password})
        if response.status_code == 200:
            self.csrf = response.json()["csrf_token"]
        return response

    def get(self, url, **kw):
        return self.client.get(url, **kw)

    def _send(self, method, url, **kw):
        headers = {"X-CSRF-Token": self.csrf, **kw.pop("headers", {})}
        return self.client.request(method, url, headers=headers, **kw)

    def post(self, url, **kw):
        return self._send("POST", url, **kw)

    def patch(self, url, **kw):
        return self._send("PATCH", url, **kw)

    def delete(self, url, **kw):
        return self._send("DELETE", url, **kw)


@pytest.fixture
def api():
    return Api


SAMPLE_DIR = Path(__file__).resolve().parent.parent / "sample_data"


@pytest.fixture
def imported(api):
    """Both sample files imported; B2 belongs to open round R2."""
    admin = api("admin01")
    for name, batch in (("eve-sample-week.json", "B1"), ("eve-sample-b2.json", "B2")):
        r = admin.post("/api/imports", files={"file": (name, (SAMPLE_DIR / name).read_bytes(), "application/json")},
                       data={"batch": batch})
        assert r.status_code == 201, r.text
    r = admin.post("/api/rounds", json={"batch": "B2"})
    assert r.status_code == 201, r.text
    return admin
