@echo off
title Scan to Play
cd /d "%~dp0"
if not "%1"=="min" (start "Scan to Play" /min cmd /c ""%~f0" min" & exit /b)
"C:\Program Files\nodejs\node.exe" server.js
if errorlevel 1 pause
