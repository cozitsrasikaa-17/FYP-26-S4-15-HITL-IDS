@echo off
title TriageKite (Docker)
cd /d "%~dp0"
if not exist ".env" (echo [X] No .env file. Copy .env.example to .env and fill in the values first. & pause & exit /b)
where node >nul 2>nul || (echo [X] Node.js not installed. & pause & exit /b)
docker info >nul 2>nul || (echo [X] Docker Desktop is not running. Open it, wait for Engine running, then run this again. & pause & exit /b)
echo Installing frontend packages...
call npm --prefix frontend ci || (pause & exit /b)
echo Building frontend...
call npm --prefix frontend run build || (pause & exit /b)
echo Starting Docker (first time takes a few minutes)...
docker compose up --build -d || (pause & exit /b)
echo.
echo Open http://127.0.0.1:8080/login
echo Sign in with the account names and passwords you set in .env
start http://127.0.0.1:8080/login
echo To stop: docker compose down   (do NOT add -v unless you want to wipe the data)
pause
