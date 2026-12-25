from __future__ import annotations

from collections.abc import Iterator
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import BACKEND_DIR, settings


class Base(DeclarativeBase):
    pass


def utcnow() -> datetime:
    """Naive UTC timestamp. Every datetime in the database is UTC without tzinfo."""
    return datetime.now(UTC).replace(tzinfo=None)


def iso(value: datetime | None) -> str | None:
    return None if value is None else value.replace(microsecond=0).isoformat() + "Z"


def make_engine(url: str) -> Engine:
    if url.startswith("sqlite"):
        engine = create_engine(url, connect_args={"check_same_thread": False})

        @event.listens_for(engine, "connect")
        def _sqlite_pragmas(dbapi_conn, _record):  # pragma: no cover - trivial
            cursor = dbapi_conn.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.close()

        return engine
    from .config import HOSTED
    # prepare_threshold=None: Neon's pooled endpoint (PgBouncer) cannot keep prepared statements.
    # On Vercel each function instance is short-lived, so connections are not pooled in-process.
    options = {"connect_args": {"prepare_threshold": None}} if url.startswith("postgresql+psycopg") else {}
    if HOSTED:
        from sqlalchemy.pool import NullPool
        options["poolclass"] = NullPool
    return create_engine(url, pool_pre_ping=True, **options)


engine = make_engine(settings.database_url)
SessionLocal = sessionmaker(engine, expire_on_commit=False)


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def migrate(target_engine: Engine | None = None) -> None:
    """Bring the schema up to date with Alembic (the only place the schema is defined)."""
    from alembic import command
    from alembic.config import Config

    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(Path(BACKEND_DIR / "migrations")))
    eng = target_engine or engine
    with eng.begin() as connection:
        if connection.dialect.name == "postgresql":
            # Several instances may start at once (Vercel cold starts, Docker restarts): one migrates, the rest wait.
            connection.exec_driver_sql("SELECT pg_advisory_xact_lock(321, 1514)")
        cfg.attributes["connection"] = connection
        command.upgrade(cfg, "head")
