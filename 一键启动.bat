@echo off
chcp 65001 >nul
title IC-RAG Workbench
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1"
    if errorlevel 1 pause
    exit /b %errorlevel%
)

".venv\Scripts\python.exe" run_web.py --restart --open
if errorlevel 1 pause
