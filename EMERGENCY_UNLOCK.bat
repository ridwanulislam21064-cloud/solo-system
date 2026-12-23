@echo off
title THE SYSTEM - EMERGENCY UNLOCK
echo =========================================================
echo   THE SYSTEM - EMERGENCY UNLOCK FAILSAFE
echo =========================================================
echo Stopping Total Lockdown Daemon and restoring Windows proxy...
where py >nul 2>&1
if %errorlevel%==0 (
    py -3 "%USERPROFILE%\Desktop\System_Wallpaper\lockdown-service\emergency_unlock.py"
) else (
    python "%USERPROFILE%\Desktop\System_Wallpaper\lockdown-service\emergency_unlock.py"
)
echo.
pause
