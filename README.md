# TriageKite – Human-in-the-Loop Intrusion Detection Dashboard

FYP-26-S4-15. React dashboard (`frontend/`) and FastAPI API (`backend/`) on one origin: the browser calls `/api`.
This version merges backend v3 (URS features and wireframe layouts) with the deployment and demo parts of the
`feat/pj-live-alerts` branch. See `CHANGES.md` for what came from where.

## Reproduce the 10,000-alert pilot

Follow the [team pilot guide](pilot/README.md) after starting the app. It includes the verified selection script, measured import time and reviewer checks. Each installation uses its own database.

## Demo (Windows, recommended)

The demo starts from an empty system ("No alerts yet") and imports the alerts live. All four accounts
(`admin01`, `analyst01`, `analyst02`, `senior01`) use the password `Demo-Pass-2026`, with no forced change.
This password is for local demos only; never use `TK_DEMO_PASSWORD` on a shared or hosted deployment.

Needs Python 3.11+ and Node.js 22+.

### First-time setup

Open Command Prompt in this folder (type `cmd` in the File Explorer address bar), then run:

```
cd backend
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python -c "import secrets; open('.env','w').write('TK_SECRET_KEY=' + secrets.token_urlsafe(48) + '\nTK_DEMO_PASSWORD=Demo-Pass-2026\n')"
.venv\Scripts\python -m app.seed --accounts
cd ..
start.bat
```

`app.seed --accounts` prints "No alerts imported" and the four accounts. `start.bat` keeps this empty database
and opens http://localhost:5180. (macOS/Linux: use `python3`, `.venv/bin/python` and `./start.sh`.)

### Reset before each demo

Close the "TriageKite API" window first, then:

```
del backend\data\triagekite.db
cd backend
.venv\Scripts\python -m app.seed --accounts
cd ..
start.bat
```
### Demo credentials:
username: admin01, analyst01, analyst02, senior01

password: Demo-Pass-2026

Approved alert source:
- Source name: Standalone Suricata 
- Security Onion version: N/A 
- Suricata version: 8.0.8 
- Ruleset: Emerging Threats Open (ET Open)
- Replay procedure: Offline processing of selected CIC-IDS2017 PCAP captures using Suricata to generate EVE JSON alerts.

### Demo steps

Use a normal browser window for `admin01` / `senior01` and an Incognito window for `analyst01` / `analyst02`.
The steps cover the M6 promise: Scopes A and B, S_base, model v1 validated and active, and B2 ranked by v1
before its review.

1. **Empty system and roles.** `analyst01`: Overview shows "No alerts yet" and the Alert Queue shows "No alerts".
   `admin01`: Overview links to **Data Import**. Point out that each role has its own menu and that the System
   Admin cannot review alerts. *(Optional: **Users and Roles** to show account management.)*
2. **Network zones, then import.** `admin01` → **Network Zones**: the internal / DMZ subnets and **Test an
   address** (saved ranges apply to later imports). Then **Data Import**: upload
   `backend/sample_data/eve-sample-week.json` as batch **B1** (332 imported, 2 rejected, 1 duplicate; show the
   rejected rows and their reasons), then `eve-sample-b2.json` as **B2** (275 imported).
3. **Open a round.** **Review Rounds** → **+ New round** for **B1** (R1; 20% chosen for double review).
   Leave B2 without a round.
4. **Triage and review.** `analyst01`: Overview charts; the top bar shows "Baseline fallback · no model", so
   every score is S_base. Alert Queue: while R1 is open it lists batch B1 only (a note says so); sort, filters,
   search, paging. Open an alert with the **Double review** badge (in the 20% sample):
   - **Details** (original severity, zones), **Raw EVE** tab, source chart, Similar Alerts.
   - **Why this priority?**: the S_base factors.
   - Set **Status** to **In Review** (status is separate from classification).
   - Save a review: classification, reason, **notes** and **Analyst confidence**.
   - Change your mind and save again: a **revision**. **Feedback History** keeps both records.
5. **Blind review.** `analyst02`: open the same alert (it is in the double-review sample, so it counts towards
   agreement and kappa in step 8); analyst01's decision is hidden. Save a different classification, then show
   **Status History**: your own save is named with its classification, while analyst01's appears only as a
   status change ("Opened for review"), without the decision.
6. *(Optional)* Search `#400` to **open** a B2 alert (the queue lists only B1 while R1 is open) and show the
   "Live review" line. **Do not save a review on it**: a B2 decision before the checkpoint would train v1 on B2,
   and B2 could then not be evaluated.
7. **Decisions.** `admin01` → **Review Rounds** → **Import decisions…** on R1 →
   `backend/sample_data/b1-feedback-sample.csv` (280 simulated decisions). Then **Close round**.
   (Do steps 4–5 before this: a closed round accepts no more reviews.)
8. **Quality and conflicts.** `senior01`: **Analytics** → Round Quality tab (agreement, Fleiss' kappa);
   **Review Management → Conflicts** → adjudicate one.
9. **Model v1.** `admin01` → **Review Rounds** → **Create checkpoint** (eligible labels only; trains candidate
   v1) → **Model Versions** → open v1: validation gate, confusion matrix. Leave analyst01's Alert Queue open in
   the other window, then **Activate v1**.
10. **Adaptive queue (the system learned).** `admin01` → **+ New round** for **B2**. `analyst01`: "Priorities were updated to model v1" →
    **What changed** → **Refresh**; Rose / Fell; the top bar now shows "Model v1". Open a **B2** alert (search
    `#400`): **Why this priority?** shows the model's adjustment, and **Priority History** shows the "Model v1
    activated" re-score before anyone reviewed B2.
11. *(Optional)* **Evaluation.** `senior01` → **Evaluation** → load
    `backend/sample_data/eve-sample-ground-truth.csv` → batch **B2** → **Run evaluation** → Results, then
    Ranking changes & learning curve. This shows the evaluation workflow (ground truth kept apart from training,
    B1 refused because v1 learned from it, a recorded run). The sample labels are synthetic and B2 is small, so
    the numbers say little about the model (here all three rankings put 20 malicious alerts in their top 20, and
    ordering by original severity reaches 90% recall soonest). The real comparison uses the LYCOS-IDS2017 labels
    of the full corpus (formal evaluation, M9).
12. **Analytics and audit.** Analyst View and the heatmap ("Open these alerts in the queue");
    `admin01` → **Audit Log** (zones, import, round, checkpoint, model activation).

Docker (option 2 below) also starts empty, but it creates only three accounts (`admin`, `lead`, `analyst`), and
`b1-feedback-sample.csv` (step 7) is written for `analyst01` and `analyst02`. To run the same demo on Docker, set
`TRIAGEKITE_ANALYST_USERNAME=analyst01` in `.env` before the first start (or run `docker compose down -v` to start
again), then add `analyst02` as a Security Analyst in **Users and Roles** before step 5. Otherwise Import
decisions rejects the rows of the missing analyst, and Round Quality shows 0 double-reviewed alerts and N/A.

## Ways to run it

There are three ways to run it. The demo above uses option 1 with an empty database.

## 1. Local run with start.bat / start.sh (SQLite, hot reload)

`start.bat` (Windows) or `./start.sh` (macOS/Linux). It creates `backend/.venv`, `backend/.env`, a SQLite
database with demo accounts (`admin01`, `analyst01`, `analyst02`, `senior01`; passwords printed once) and
sample data, then opens http://localhost:5180. For an empty start with the `Demo-Pass-2026` accounts, use the
first-time setup in **Demo** above instead. Details and the M6 demo (CSV decisions → checkpoint → model v1 →
rank B2) are in `backend/README.md`.

## 2. Local demo with Docker (PostgreSQL + Caddy)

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

Demo path: sign in as **admin** → **Data Import** → upload `backend/sample_data/eve-sample-week.json`, choose **Batch B1** (every file belongs to a batch: B0 pilot, B1–B4 review rounds, B5 holdout) →
(optionally **Network Zones** first: ranges you save apply to later imports) → sign out, sign in as **analyst** → search an IP or signature in the top bar (or `#308` for an alert ID) → open an
alert → save a review, then a revision → **Feedback History** and **Analytics** → sign in as **lead** →
**Analytics** → Round Quality tab → **Export CSV**.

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

## 3. Hosted demo on Vercel + Neon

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

## Tests

```
cd backend && python -m pytest -q                       # 76 tests, SQLite
cd frontend && npm run lint && npm run build
node check-stack.mjs                                    # against a running stack (see above)
```
