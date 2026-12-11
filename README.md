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

## Run with local PostgreSQL

Use a local PostgreSQL database named `hitl_ids` owned by `hitl_app`. In `.env`, set `POSTGRES_PASSWORD` to that role's password and `POSTGRES_PORT` to the local port (the default is 5433). Use the same TriageKite account settings as above.

From the repository root, start FastAPI in one PowerShell window.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
.\.venv\Scripts\python.exe -m uvicorn Main:app --app-dir backend --host 127.0.0.1 --port 8000
```

In another PowerShell window, run `npm --prefix frontend ci` followed by `npm --prefix frontend run dev -- --host 127.0.0.1`, then open [TriageKite sign-in](http://127.0.0.1:5173/login).
