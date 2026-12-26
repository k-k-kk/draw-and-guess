@echo off
cd /d "%~dp0"
title Draw and Guess - Game Server (Port 3000)

if not exist "node_modules" (
    echo Installing dependencies...
    call npm install
)

node server.js
pause
