# TriageKite – Human-in-the-Loop Intrusion Detection Dashboard

FYP-26-S4-15. React dashboard (`frontend/`) and FastAPI API (`backend/`) on one origin: the browser calls `/api`.
This version merges backend v3 (URS features and wireframe layouts) with the deployment and demo parts of the
`feat/pj-live-alerts` branch. See `CHANGES.md` for what came from where.

There are three ways to run it.

## 1. Local demo with Docker (PostgreSQL + Caddy)

Needs Docker Desktop and Node.js 22+.

1. Copy `.env.example` to `.env` and fill in every value. Use letters and digits only for `POSTGRES_PASSWORD`.
   The three `TRIAGEKITE_*_PASSWORD` values create the `admin`, `lead` and `analyst` accounts on the first start
   (12–256 characters). They are ready to use, without a forced password change. An existing account keeps its
   password; changing `.env` later does not reset it.
2. Build the dashboard and start the stack from this folder:

   ```
   npm --prefix frontend ci
   npm --prefix frontend run build
   docker compose up --build -d
   ```

3. Open http://127.0.0.1:8080/login. `http://127.0.0.1:8080/api/health/db` should answer `{"database":"ok"}`.

Demo path: sign in as **admin** → **Admin → Data Import** → upload `backend/sample_data/eve-sample-week.json`, choose **Batch B1** (every file belongs to a batch: B0 pilot, B1–B4 review rounds, B5 holdout) →
(optionally **Network Zones** first: ranges you save apply to later imports) → sign out, sign in as **analyst** → search an IP or signature in the top bar (or `#308` for an alert ID) → open an
alert → save a review, then a revision → **Feedback History** and **Analytics** → sign in as **lead** →
**Review management → Round Quality Report** → **Export CSV**.

The System Admin manages accounts, imports, rounds and models but does not review alerts (URS roles).

Stop with `docker compose down` (keeps the data) or `docker compose down -v` (deletes the database volume).

### Check a running stack

With a **new, empty** database and all three account passwords set, `node check-stack.mjs` signs in through
the same address as the browser and checks health, roles, import counts, search, paging, the stale-save
refusal, revisions, conflicts, the report and sign-out. For a throw-away copy:

```
docker compose -p tk-check up --build -d
node check-stack.mjs
docker compose -p tk-check down -v
```

(Set the variables from `.env` in that shell first, and `TRIAGEKITE_HTTP_PORT` if you changed the port.)

## 2. Hosted demo on Vercel + Neon

One Vercel project with the repository root as its Root Directory. `vercel.json` uses Vercel Services: `/api/*`
goes to FastAPI (`backend/`, entry `app.main:app`) and everything else to the Vite build, on one origin.

1. Create a Neon database (or a branch just for the demo) and copy its **pooled** connection URL, including
   `sslmode=require`. A `postgres://` or `postgresql://` URL is converted automatically.
2. Import the GitHub repository in Vercel and keep the Root Directory at `./`. Remove old framework, build
   command, output and rewrite overrides from an earlier frontend-only setup.
3. Set these environment variables (never in the repository or in a `VITE_*` variable):

   | Variable | Value |
   | --- | --- |
   | `DATABASE_URL` | Neon pooled connection string |
   | `TK_SECRET_KEY` | Long random string, the same for every instance |
   | `TRIAGEKITE_ADMIN_PASSWORD` | Admin password, 12–256 characters (`TRIAGEKITE_ADMIN_USERNAME` optional, default `admin`) |
   | `TRIAGEKITE_LEAD_PASSWORD`, `TRIAGEKITE_ANALYST_PASSWORD` | Optional, to create those accounts |

4. Deploy, then open `/api/health/db` (expect `{"database":"ok"}`) and `/login`.

Notes for hosting:
* The schema is migrated on start-up. A database lock makes sure only one instance migrates at a time.
* Cookies are `Secure` automatically on Vercel production and preview deployments.
* Uploads are limited to **4 MB** per file on Vercel (its request limit). Split bigger EVE files on complete lines.
  Docker and local runs keep the normal limit.
* Trained models are stored in the database (append-only, with their SHA-256), because Vercel has no lasting disk.
* Training uses scikit-learn. Scoring does not (it reads the stored tree), so imports and the queue work even if
  you leave training to a local run. Check the function size in the Vercel build log after the first deploy.
* Give preview deployments their own Neon branch and passwords.

## 3. Development (hot reload, SQLite)

`start.bat` (Windows) or `./start.sh` (macOS/Linux). It creates `backend/.venv`, `backend/.env`, a SQLite
database with demo accounts (`admin01`, `analyst01`, `analyst02`, `senior01`; passwords printed once) and
sample data, then opens http://localhost:5180. Details and the M6 demo (CSV decisions → checkpoint → model v1 →
rank B2) are in `backend/README.md`.

In development, the pages that still use sample data (System States, Override Refusals) are shown with a
"Sample data" notice. A production
build (`npm run build`, used by Docker and Vercel) hides them, so a demo only shows real data. Build with
`VITE_SHOW_SAMPLES=true` to include them.

## Tests

```
cd backend && python -m pytest -q                       # 74 tests, SQLite
cd frontend && npm run lint && npm run build
node check-stack.mjs                                    # against a running stack (see above)
```
