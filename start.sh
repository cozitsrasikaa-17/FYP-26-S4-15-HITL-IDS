#!/usr/bin/env bash
# macOS / Linux: start the API and the dashboard. Stop with Ctrl+C.
set -euo pipefail
cd "$(dirname "$0")"
command -v python3 >/dev/null || { echo "Python 3.11+ is required"; exit 1; }
command -v npm >/dev/null || { echo "Node.js is required (https://nodejs.org)"; exit 1; }

[ -d backend/.venv ] || python3 -m venv backend/.venv
backend/.venv/bin/python -m pip install -q -r backend/requirements.txt
if [ ! -f backend/.env ]; then
  backend/.venv/bin/python -c "import secrets; open('backend/.env','w').write('TK_SECRET_KEY=' + secrets.token_urlsafe(48) + '\n')"
  echo "Created backend/.env with a new secret key."
fi
if [ ! -f backend/data/triagekite.db ]; then
  (cd backend && .venv/bin/python -m app.seed --demo)
  echo; read -r -p "Write down the passwords above, then press Enter... "
fi
(cd backend && .venv/bin/python -m uvicorn app.main:app --host 127.0.0.1 --port 8000) &
API_PID=$!
trap 'kill $API_PID 2>/dev/null' EXIT
cd frontend
[ -d node_modules ] || npm install
npm run dev -- --strictPort
