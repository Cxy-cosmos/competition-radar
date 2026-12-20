@echo off
rem Keep the local data service alive (called at logon)
cd /d "%~dp0"
netstat -ano | findstr ":8777" | findstr LISTENING >nul
if not errorlevel 1 exit /b 0
start "" /b pythonw serve.py 8777
