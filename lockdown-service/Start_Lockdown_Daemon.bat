@echo off
title THE SYSTEM - PC Total Lockdown Daemon
cd /d "%~dp0"
echo Starting THE SYSTEM PC Total Lockdown Daemon (http://127.0.0.1:47821)...
where py >nul 2>&1
if %errorlevel%==0 (
    py -3 "%~dp0lockdown_daemon.py"
) else (
    python "%~dp0lockdown_daemon.py"
)
if %errorlevel% neq 0 (
    echo.
    echo [ERROR] Lockdown daemon exited with code %errorlevel%.
    pause
)
