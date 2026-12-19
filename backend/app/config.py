"""Settings. Secrets come from the environment or backend/.env (NFR-SEC-06); parameters from config/*.yaml."""
from __future__ import annotations

import logging
import os
import secrets
from dataclasses import dataclass, field
from functools import cached_property
from pathlib import Path

import yaml

BACKEND_DIR = Path(__file__).resolve().parent.parent
log = logging.getLogger("triagekite")


def _load_dotenv(path: Path) -> None:
    """Minimal .env reader: KEY=VALUE lines; real environment variables win."""
    if not path.is_file():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


_load_dotenv(BACKEND_DIR / ".env")


def _flag(name: str, default: bool) -> bool:
    value = os.environ.get(name)
    return default if value is None else value.strip().lower() in {"1", "true", "yes", "on"}


HOSTED = os.environ.get("VERCEL") == "1"  # Vercel sets VERCEL=1 in its functions


def _database_url() -> str:
    """DATABASE_URL as given by Neon/Docker (postgres:// or postgresql://) or SQLAlchemy form; SQLite by default."""
    url = os.environ.get("DATABASE_URL", "").strip()
    if not url:
        if HOSTED:
            raise RuntimeError("Set DATABASE_URL to the Neon connection string in the Vercel project.")
        return f"sqlite:///{(BACKEND_DIR / 'data' / 'triagekite.db').as_posix()}"
    for prefix in ("postgres://", "postgresql://"):
        if url.startswith(prefix):
            return "postgresql+psycopg://" + url.removeprefix(prefix)
    return url


@dataclass
class Settings:
    database_url: str = field(default_factory=_database_url)
    secret_key: str = field(default_factory=lambda: os.environ.get("TK_SECRET_KEY", ""))
    # Secure cookies on HTTPS deployments: set TK_COOKIE_SECURE, or automatic on Vercel production/preview.
    cookie_secure: bool = field(default_factory=lambda: _flag("TK_COOKIE_SECURE", False)
                                or os.environ.get("VERCEL_ENV") in ("production", "preview"))
    max_upload_bytes: int = field(default_factory=lambda: 4 * 1024 * 1024 if HOSTED else 0)  # 0: params.yaml limit
    allowed_origins: list[str] = field(default_factory=lambda: [
        o.strip() for o in os.environ.get("TK_ALLOWED_ORIGINS", "http://localhost:5180").split(",") if o.strip()])
    params_file: Path = field(default_factory=lambda: Path(os.environ.get("TK_PARAMS_FILE", BACKEND_DIR / "config" / "params.yaml")))
    zones_file: Path = field(default_factory=lambda: Path(os.environ.get("TK_ZONES_FILE", BACKEND_DIR / "config" / "zones.yaml")))

    def __post_init__(self) -> None:
        if not self.secret_key and HOSTED:
            raise RuntimeError("Set TK_SECRET_KEY in the Vercel project (every instance must share it).")
        if not self.secret_key:
            # Sessions will not survive a restart. Set TK_SECRET_KEY in backend/.env.
            log.warning("TK_SECRET_KEY is not set; using a random key for this run only.")
            self.secret_key = secrets.token_urlsafe(48)
        if self.database_url.startswith("sqlite:///"):
            Path(self.database_url.removeprefix("sqlite:///")).parent.mkdir(parents=True, exist_ok=True)

    @cached_property
    def params(self) -> dict:
        return yaml.safe_load(self.params_file.read_text(encoding="utf-8"))

    @cached_property
    def zones(self) -> dict:
        return yaml.safe_load(self.zones_file.read_text(encoding="utf-8"))

    @property
    def security(self) -> dict:
        return self.params["security"]


settings = Settings()
