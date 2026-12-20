@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo  Competition Radar - fetch official data
echo ============================================
python updater.py
echo.
echo Starting local data service on port 8777 ...
start "" /min cmd /c "python serve.py 8777"
timeout /t 2 >nul
start "" "http://127.0.0.1:8777/competition-radar.html?data=/competitions.live.json"
echo.
echo Page opened. Keep this window open while syncing.
echo Press any key to stop the data service.
pause >nul
taskkill /f /im python.exe >nul 2>&1
