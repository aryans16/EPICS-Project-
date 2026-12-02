@echo off
title Jarvis Tunnel Loop
cd /d "%~dp0"
echo Starting Auto-Recovering Tunnel...

:loop
echo [%time%] Starting LocalTunnel...
call npm run start:remote
echo [%time%] LocalTunnel crashed or disconnected! Waiting 5 seconds before retrying...
timeout /t 5 >nul
goto loop
