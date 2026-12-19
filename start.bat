@echo off
title TriageKite
cd /d "%~dp0"

where python >nul 2>nul
if errorlevel 1 (
  echo [X] Python 3.11 or newer is not installed. Get it from https://www.python.org/downloads/
  pause
  exit /b
)
where node >nul 2>nul
if errorlevel 1 (
  echo [X] Node.js is not installed. Get the LTS version from https://nodejs.org
  pause
  exit /b
)

rem ---- Backend (FastAPI) ----
if not exist backend\.venv (
  echo First run: creating the Python environment...
  python -m venv backend\.venv
)
call backend\.venv\Scripts\python -m pip install -q -r backend\requirements.txt
if not exist backend\.env (
  backend\.venv\Scripts\python -c "import secrets; open('backend/.env','w').write('TK_SECRET_KEY=' + secrets.token_urlsafe(48) + '\n')"
  echo Created backend\.env with a new secret key.
)
if not exist backend\data\triagekite.db (
  pushd backend
  .venv\Scripts\python -m app.seed --demo
  popd
  echo.
  echo Write down the passwords above. Each user must set a new one at first sign-in.
  pause
)
start "TriageKite API" cmd /k "cd /d %~dp0backend && .venv\Scripts\python -m uvicorn app.main:app --host 127.0.0.1 --port 8000"

rem ---- Frontend (Vite) ----
cd frontend
if not exist node_modules (
  echo First run: installing packages, please wait 1-2 minutes...
  call npm install
)
echo Dashboard: http://localhost:5180  (close both windows to stop)
call npm run dev -- --strictPort --open
pause
