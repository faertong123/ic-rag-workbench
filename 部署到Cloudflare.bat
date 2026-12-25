@echo off
setlocal
cd /d "%~dp0"
if exist "worker\wrangler.domain.jsonc" (
  echo [IC-RAG] Found worker\wrangler.domain.jsonc, deploying custom domain...
  call npm --prefix worker run deploy:domain
) else (
  echo [IC-RAG] Building frontend and deploying to Cloudflare Workers (*.workers.dev)...
  call npm --prefix worker run deploy
)
if errorlevel 1 (
  echo.
  echo [ERROR] Deploy failed. If not logged in yet, run:
  echo   npx --prefix worker wrangler login
  echo Then re-run this script.
  pause
  exit /b 1
)
echo.
echo [OK] Deploy finished!
pause
