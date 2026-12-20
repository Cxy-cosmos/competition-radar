@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo [%date% %time%] start >> update.log
python updater.py --quiet >> update.log 2>&1
echo [%date% %time%] done >> update.log
