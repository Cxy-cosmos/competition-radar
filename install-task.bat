@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ==================================================
echo  Competition Radar - auto update setup
echo  1) fetch official data every day at 08:00
echo  2) keep local data service running at logon
echo ==================================================
echo.
set "UPD=%~dp0daily-update.bat"
set "SRV=%~dp0start-server.bat"
if not exist "%UPD%" ( echo [x] daily-update.bat missing & pause & exit /b 1 )
if not exist "%SRV%" ( echo [x] start-server.bat missing & pause & exit /b 1 )

echo [1/2] daily update task ...
schtasks /Create /TN "CompetitionRadar_DailyUpdate" /TR "\"%UPD%\"" /SC DAILY /ST 08:00 /F
if errorlevel 1 ( echo [x] failed, try "Run as administrator" & pause & exit /b 1 )

echo [2/2] data server at logon ...
schtasks /Create /TN "CompetitionRadar_DataServer" /TR "\"%SRV%\"" /SC ONLOGON /F
if errorlevel 1 ( echo [!] skipped )

echo.
echo ===== installed =====
schtasks /Query /TN "CompetitionRadar_DailyUpdate" /FO LIST
schtasks /Query /TN "CompetitionRadar_DataServer" /FO LIST 2>nul
echo.
echo Run now :  schtasks /Run /TN "CompetitionRadar_DailyUpdate"
echo Remove  :  schtasks /Delete /TN "CompetitionRadar_DailyUpdate" /F
echo            schtasks /Delete /TN "CompetitionRadar_DataServer" /F
echo.
echo Tip: reader URL -> http://127.0.0.1:8777/competition-radar.html?data=/competitions.live.json
pause
