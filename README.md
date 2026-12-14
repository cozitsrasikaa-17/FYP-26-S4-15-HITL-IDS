# TriageKite live demo

Run the demo locally against PostgreSQL. An administrator can sign in, import a Suricata EVE JSON file, review an alert, and export the review report.

1. Copy `.env.example` to `.env`. Set `POSTGRES_PASSWORD` and choose a unique `TRIAGEKITE_ADMIN_PASSWORD` of at least 12 characters. The default admin username is `admin`. The optional lead and analyst passwords create separate accounts for testing roles. Accounts are created on first startup. Existing accounts retain their stored passwords.
2. Build the frontend and start the stack from the repository root.

   ```powershell
   npm --prefix frontend ci
   npm --prefix frontend run build
   docker compose up --build -d
   ```

3. Open [TriageKite sign-in](http://127.0.0.1:8080/login). In the live workspace, use **Admin → Data Import** to upload UTF-8, line-delimited EVE JSON up to 5 MiB. Open an imported alert, record a decision, and open **Feedback History** to confirm it. Select **Review report** to see the database totals and export the CSV.

The administrator can import, review, and run the report. Analysts can review and see their own feedback. SOC leads can see all feedback and run the report. The report counts each reviewed alert once using its latest saved decision, while Feedback History retains revisions.

## Using live data

Production builds open the live workspace and require sign-in. The Vite development server also supports the design preview at `/login?source=sample`. Use `/login` to test live data in development.

- **Overview** shows all imported alerts. The chart includes the most recent 168 active capture hours. Alerts with no usable offset-aware timestamp still count in totals. Select an hour, signature, category, severity or review status to open filtered results. The queue shows 100 matches at a time.
- **Analytics** uses the date a decision was saved (UTC). Daily bars count every save. The false positive share uses the last decision per alert within the selected period. The median uses elapsed time from import to an original decision. Older rows with unknown import time are excluded from this calculation.
- Analysts see their own review activity. Leads and administrators can compare reviewers, inspect conflicts and export the report. Conflicts compare each reviewer's latest classification. They link to feedback for inspection.
- Preferences save the Feedback History time zone and page size for each account. The administrator can inspect account roles, sign-in events and review activity.
- Model training, ranking evaluation, round management, priority overrides and formal adjudication remain outside this live flow. A review summary does not measure model accuracy.

## Docker regression check

Use a new local database. The following PowerShell runs a disposable check with Node 22 or later after building the frontend. It imports 353 distinct synthetic alerts, checks permissions and paging, and compares analytics with the report. Run it in a separate PowerShell window to isolate the temporary environment variables. Close that window when finished.

```powershell
$project = 'tk-check-' + [guid]::NewGuid().ToString('N')
$env:TRIAGEKITE_HTTP_PORT = '18081'
$env:POSTGRES_PORT = '15438'
$env:POSTGRES_PASSWORD = [guid]::NewGuid().ToString()
$env:TRIAGEKITE_ADMIN_PASSWORD = [guid]::NewGuid().ToString()
$env:TRIAGEKITE_ANALYST_PASSWORD = [guid]::NewGuid().ToString()
$env:TRIAGEKITE_LEAD_PASSWORD = [guid]::NewGuid().ToString()
docker compose -p $project up --build -d
# Wait for the API to respond with database ok.
Invoke-RestMethod http://127.0.0.1:18081/api/health/db
node check-dashboard.mjs
# Remove only this temporary project and its test volume.
docker compose -p $project down -v
```

## Hosted demo on Vercel and Neon

Use **one Vercel project** with the repository root as its Root Directory. The root [vercel.json](./vercel.json) uses [Vercel Services (Beta)](https://vercel.com/docs/services) for Vite and FastAPI. [Service routing](https://vercel.com/docs/services/routing) preserves the incoming path. Requests to `/api/*` go to FastAPI. Static assets and React routes go to Vite. Both share the browser origin and session cookie.

1. Create a dedicated Neon database or branch for the demo. Copy the [pooled connection URL](https://neon.com/docs/connect/connect-from-any-app) including its TLS parameters. Use an account that can create tables in the demo schema.
2. In Vercel, import this GitHub repository. Select the branch with these changes for production, or merge them into the team's production branch first. Keep the Root Directory at **./**. Remove any project-wide framework, build command and output overrides from a previous frontend-only setup. Keep any old external API rewrites disabled.
3. Set the following environment variables in Vercel before deploying. Never put these values in the repository or in a `VITE_*` variable.

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Full Neon PostgreSQL connection string |
| `TRIAGEKITE_ADMIN_PASSWORD` | Unique administrator password, 12–256 characters |
| `TRIAGEKITE_ADMIN_USERNAME` | Optional username, defaults to `admin` |
| `TRIAGEKITE_ANALYST_PASSWORD`, `TRIAGEKITE_LEAD_PASSWORD` | Optional distinct passwords to create the analyst and lead accounts |

4. Remove obsolete `TRIAGEKITE_API_ORIGIN` and `TRIAGEKITE_FRONTEND_ORIGIN` values from the project. Production and preview sessions use secure cookies. Scope secrets to the intended environment. Give previews a separate Neon branch and different credentials if you enable them. The API initializes tables on first start. Changing a bootstrap password will not reset an existing user.
5. Deploy and open `/api/health/db` on the Vercel URL. Expect `{"database":"ok"}`. Visit `/login`, import an approved EVE file, search by IP or signature, save and revise a decision, check Feedback History and Analytics, then export the report. Refresh a detail URL and sign out before sharing the link.

The hosted upload limit is **4 MiB per file** to leave room for multipart formatting under the [default Vercel request limit](https://vercel.com/docs/functions/limitations). Split bigger files on complete JSON lines. Docker Compose retains the local 5 MiB limit. Docker and Caddy are only used for local development.

## Run with local PostgreSQL

Use a local PostgreSQL database named `hitl_ids` owned by `hitl_app`. In `.env`, set `POSTGRES_PASSWORD` to that role's password and `POSTGRES_PORT` to the local port (the default is 5433). Use the same TriageKite account settings as above.

From the repository root, start FastAPI in one PowerShell window.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
.\.venv\Scripts\python.exe -m uvicorn Main:app --app-dir backend --host 127.0.0.1 --port 8000
```

In another PowerShell window, run `npm --prefix frontend ci` followed by `npm --prefix frontend run dev -- --host 127.0.0.1`, then open [TriageKite sign-in](http://127.0.0.1:5173/login).
