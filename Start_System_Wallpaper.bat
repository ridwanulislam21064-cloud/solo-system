@echo off
title Solo Leveling — THE SYSTEM Wallpaper Launcher
set "APP_DIR=%USERPROFILE%\Desktop\System_Wallpaper\desktop-wallpaper"

if not exist "%APP_DIR%\main.py" (
    echo [ERROR] Could not find "%APP_DIR%\main.py"
    pause
    exit /b 1
)

where pythonw.exe >nul 2>&1
if %errorlevel%==0 (
    start "" pythonw.exe "%APP_DIR%\main.py"
) else (
    start "" python.exe "%APP_DIR%\main.py"
)
exit /b 0
