"""TriageKite API. Run from backend/:  python -m uvicorn app.main:app --port 8000"""
from __future__ import annotations

import os
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from sqlalchemy.orm import Session

from .config import settings
from .bootstrap import bootstrap_accounts
from .db import SessionLocal, get_db, migrate
from .errors import ApiError, install_error_handlers
from .routers import alerts, analytics, audit_log, auth, feedback, imports, import_source, learning, overview, evaluation, insights, reports, review, rounds, users, weights, zones


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if os.environ.get("TK_AUTO_MIGRATE", "1") == "1":
        migrate()
    with SessionLocal() as db:  # accounts from TRIAGEKITE_*_PASSWORD (Docker, Vercel)
        bootstrap_accounts(db)
    yield


app = FastAPI(title="TriageKite API", version="0.1.0", lifespan=lifespan,
              docs_url="/api/docs", openapi_url="/api/openapi.json", redoc_url=None)
install_error_handlers(app)

app.add_middleware(  # NFR-SEC-08: only the dashboard's own origin, never a wildcard
    CORSMiddleware, allow_origins=settings.allowed_origins, allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"], allow_headers=["Content-Type", "X-CSRF-Token", "X-Signout-Reason"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    headers = response.headers
    headers.setdefault("X-Content-Type-Options", "nosniff")
    headers.setdefault("X-Frame-Options", "DENY")
    headers.setdefault("Referrer-Policy", "no-referrer")
    if request.url.path.startswith("/api/docs"):
        headers.setdefault("Content-Security-Policy", "frame-ancestors 'none'")
    else:
        headers.setdefault("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
    if request.url.path.startswith("/api/"):
        headers.setdefault("Cache-Control", "no-store")
    if settings.cookie_secure:
        headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
    return response


for module in (auth, users, overview, alerts, feedback, imports, import_source, rounds, audit_log, analytics, learning, reports, zones, weights, review, evaluation, insights):
    app.include_router(module.router)


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok"}


@app.get("/api/health/db")
def health_db(db: Session = Depends(get_db)) -> dict:
    try:
        db.execute(text("SELECT 1"))
    except Exception:  # noqa: BLE001 - report, do not leak details
        raise ApiError(503, "database_unavailable", "The database cannot be reached.") from None
    return {"database": "ok"}
