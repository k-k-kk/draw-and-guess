@echo off
cd /d "%~dp0"
title Draw and Guess - Public Tunnel Launcher

if not exist "node_modules" (
    echo Installing dependencies...
    call npm install
)

node tunnel.js
pause
