# TriageKite API (FastAPI)

Sign-in, users, EVE JSON import, the Alert Queue, Alert Details, analyst reviews, review rounds with
double-review sampling and CSV feedback import, checkpoints, model v1 (decision tree) with its
validation gate and baseline fallback, batch rankings and the audit log. The React dashboard in `../frontend` calls it on the same origin under `/api`.

## Run it

Easiest: `start.bat` (Windows) or `./start.sh` (macOS/Linux) in the project root. They create
`backend/.venv`, a `backend/.env` with a random secret key, a SQLite database with demo accounts and
sample alerts, then start the API on port 8000 and the dashboard on http://localhost:5180.

By hand, from `backend/` (Python 3.11 or newer):

```
python -m venv .venv
.venv\Scripts\activate            # macOS/Linux: source .venv/bin/activate
pip install -r requirements-dev.txt
copy .env.example .env            # then set TK_SECRET_KEY (see the file)
python -m app.seed --demo         # accounts + B1 and B2 sample alerts + blind round R1 for B1
                                  # or: python -m app.seed --accounts   (accounts only, no alerts)
python -m uvicorn app.main:app --port 8000
```

The seed prints a temporary password for each account once (`admin01`, `analyst01`, `analyst02`,
`senior01`). Each user must choose a new password at first sign-in. For a quick local demo only,
set `TK_DEMO_PASSWORD` in `.env` before seeding to give every demo account that password.

API documentation (OpenAPI): http://localhost:8000/api/docs

## Demo: start from an empty system

To open the demo on the "No alerts yet" screens and import the alerts live:

1. Stop the API. Delete `backend/data/triagekite.db` (this removes all local data).
2. Set `TK_DEMO_PASSWORD` in `backend/.env` (at least 12 characters), then run `python -m app.seed --accounts`.
   It creates `admin01`, `analyst01`, `analyst02` and `senior01` with that password and imports nothing.
   (`start.bat` / `start.sh` seed only when the database file is missing, so they keep this empty database.)
3. Start the API and the dashboard. Sign in as `analyst01`: Overview shows "No alerts yet" and the Alert Queue
   shows "No alerts".
4. Sign in as `admin01`: Overview links to **Data Import**. Import `backend/sample_data/eve-sample-week.json` as
   batch **B1**, then `eve-sample-b2.json` as **B2**.
5. **Review Rounds**: open round **R1** for B1. Leave B2 without a round so model v1 can rank it first.
   You now have the same alerts (#1–#332 in B1, #333–#607 in B2) and round as after `python -m app.seed --demo`;
   continue with the M6 demo below.

## Demo: from feedback to model v1 (M6)

After `python -m app.seed --demo`, sign in as `admin01`:

1. **Review Rounds** → one row per batch B0–B5; R1 (batch B1) is open and 20% of B1 is marked for double review
   (seed shown in Round R1 · details).
2. **Import decisions…** on R1 → choose `sample_data/b1-feedback-sample.csv` (280 simulated decisions
   by analyst01/analyst02 with some double reviews and conflicts; `make_feedback_sample.py` writes it).
   Rejected rows are listed with the reason. Analysts can also review in the UI as usual.
3. **Close round…** on R1 → decisions and conflicts become visible; a lead can adjudicate conflicts.
4. **Create checkpoint** → the eligible labels are frozen (open-round, Needs Investigation, conflicting,
   B0 and B5 labels are excluded and counted).
5. **Create checkpoint** also trains a candidate from the snapshot (shown in the message and on Model Versions). The latest 20% of labels by event time validate it;
   it is *Validated* only with balanced accuracy ≥ 0.60, both classes predicted and ≥ 5 validation
   labels per class. Otherwise it stays *Failed validation* and the queue stays on S_base.
6. **Open candidate v1** → the candidate page shows the four steps, the validation gate, the confusion matrix and
   the checks. **Activate v1** → the stored tree's SHA-256 is checked, every alert is re-scored
   (`S_final = clip(S_base + A_learned, 0, 100)`, Severity-1 alerts never pushed down) and a priority
   record is written. Restore brings back an earlier validated version the same way.
7. **+ New round** for B2.
8. As senior01: **Evaluation** → Load ground-truth file `sample_data/eve-sample-ground-truth.csv` (synthetic stand-in
   for LYCOS-IDS2017) → Batch B2 → Run evaluation. B1 is refused (inside v1's snapshot), B0 always, B5 until the freeze.
   The run opens on Results; Run details and Ranking changes & learning curve are tabs, and the run stays in the URL.
   After **Activate v1**, an analyst whose queue was open sees "Priorities were updated to model v1": **What changed**
   lists the alerts that moved 5 points or more and **Refresh** applies the new order (C-AV-06).

**Scoring Weights** saves a new weights version (w2, w3, …) for later imports only; it is locked when
`evaluation.config_frozen` is true in `config/params.yaml` or `TK_CONFIG_FROZEN=1` (C-SC-02).

If the stored model does not match its recorded SHA-256, scoring switches to baseline fallback and the reason
is shown in the top bar and the queue.

8. **Round Quality Report** (lead) → percentage agreement, Fleiss' kappa, agreement matrix, class balance,
   eligibility and the round's conflicts; **Conflicts** lists them for adjudication on Alert Details.

For Docker and Vercel, see the README in the project root.

## PostgreSQL

Set `DATABASE_URL=postgresql+psycopg://USER:PASSWORD@HOST:5432/triagekite` in `.env`. The schema is
created by Alembic on start-up (`TK_AUTO_MIGRATE=0` turns that off; then run `python -m alembic upgrade head`).
The first migration adds database triggers that refuse UPDATE and DELETE on `audit_events`,
`feedback`, `status_changes` and `priority_records` (NFR-SEC-10, B-RP-01). For production also give
the application's database role only `SELECT, INSERT` on those four tables.

## Tests

```
python -m pytest -q                                                     # SQLite
DATABASE_URL=postgresql+psycopg://postgres@localhost:5432/tk_test python -m pytest -q   # PostgreSQL
```

Tests cover sign-in, lockout, idle timeout, CSRF, forced password change, role enforcement,
import validation, duplicates, S_base, reason codes, revisions, append-only tables, blind rounds,
adjudication, similar alerts, the Overview counts, double-review sampling, CSV feedback import,
checkpoint eligibility, training and the validation gate, activation, restore, integrity fallback and
batch ranking. `TK_MODELS_DIR` points tests at a temporary model folder.

## What is where

| File | Purpose |
| --- | --- |
| `app/routers/auth.py` | Login, logout, session check, password change |
| `app/routers/users.py` | Users and Roles (admin) |
| `app/routers/imports.py`, `app/eve_import.py` | EVE JSON upload and validation |
| `app/routers/alerts.py` | Queue, details, raw EVE, status, feedback, similar alerts |
| `app/routers/feedback.py` | Feedback History |
| `app/routers/rounds.py` | Open (with 20% double-review sample) and close rounds, CSV template and decision import |
| `app/learning.py`, `app/routers/learning.py` | Checkpoints, training, validation gate, model files, activation, restore, fallback, rankings |
| `app/routers/audit_log.py` | Audit Log, CSV export, access-denied reports |
| `app/routers/overview.py` | Overview counts |
| `app/reviews.py` | Reason codes, blind-round visibility, conflicts |
| `app/scoring.py` | Zones and S_base |
| `config/params.yaml`, `config/zones.yaml` | Parameters (P-xx, learning, rounds) and subnet map |
| `app/routers/reports.py` | Round Quality Report, review coverage, Conflicts list, Status History |
| `app/bootstrap.py` | Accounts from `TRIAGEKITE_*_PASSWORD` (Docker, Vercel) |
| `model_artifacts` table | Trained trees as JSON (never pickle) with SHA-256; append-only, so hosted instances can load them |

## Security choices

* Passwords: Argon2id (argon2-cffi). Never stored or logged in plain text. Temporary passwords are
  shown once and must be changed at first sign-in.
* Session: signed JWT in an `HttpOnly; SameSite=Strict` cookie scoped to `/api`, backed by a
  `sessions` row so the server can end it (sign-out, deactivation, password change, idle timeout).
* Idle timeout 30 minutes and lockout after 5 failures for 15 minutes, both enforced on the server
  per account (P-23, P-24).
* CSRF: every POST/PATCH/PUT/DELETE must send the `X-CSRF-Token` issued at sign-in.
* Roles are checked on every API route; refusals and pages opened by URL are written to the audit log.
* Headers: CSP, X-Frame-Options, X-Content-Type-Options, Referrer-Policy, `Cache-Control: no-store`,
  HSTS when `TK_COOKIE_SECURE=true`. CORS allows only `TK_ALLOWED_ORIGINS`.
* CSV export prefixes cells that start with `= + - @` so a spreadsheet will not run them.
