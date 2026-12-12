@echo off
title SkripsiFormat UPI 2024 Server
cd /d "%~dp0"
echo Menjalankan SkripsiFormat UPI 2024 di http://127.0.0.1:8765 ...
start "" "http://127.0.0.1:8765"
python -u local_dev.py
pause
