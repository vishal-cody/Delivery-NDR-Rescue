@echo off
cd /d "%~dp0"
echo Relay demo at http://127.0.0.1:8787/
node src/server.js
if errorlevel 1 pause
