import os
from pathlib import Path

import psycopg
from dotenv import load_dotenv
from psycopg.rows import dict_row

load_dotenv(Path(__file__).resolve().parent.parent / ".env")


def connect_db():
    url = os.getenv("DATABASE_URL")
    if os.getenv("VERCEL") == "1" and not url:
        raise RuntimeError("Set DATABASE_URL to the Neon connection string in Vercel")
    if url:
        return psycopg.connect(url, connect_timeout=10, prepare_threshold=None, row_factory=dict_row)
    return psycopg.connect(
        host=os.getenv("POSTGRES_HOST", "127.0.0.1"),
        port=os.getenv("POSTGRES_PORT", "5433"),
        dbname="hitl_ids",
        user="hitl_app",
        password=os.environ["POSTGRES_PASSWORD"],
        connect_timeout=5,
        row_factory=dict_row,
    )
