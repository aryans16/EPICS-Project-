@echo off
title Jarvis Tunnel Loop
cd /d "%~dp0"
echo Starting Auto-Recovering Tunnel...

:loop
echo [%time%] Starting remote tunnel...
call npm run start:remote
if not errorlevel 1 goto :eof
echo [%time%] Tunnel disconnected or failed! Waiting 5 seconds before retrying...
timeout /t 5 >nul
goto loop
