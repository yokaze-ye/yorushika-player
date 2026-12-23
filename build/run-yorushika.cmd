@echo off
rem Same safe launcher as start-yorushika.cmd (kept for old shortcuts; no --no-sandbox).
cd /d "%~dp0"
powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "Get-ChildItem -LiteralPath . -File -ErrorAction SilentlyContinue | Where-Object { $_.Extension -in '.exe','.cmd','.bat' } | ForEach-Object { Unblock-File -LiteralPath $_.FullName -ErrorAction SilentlyContinue }" >nul 2>nul
start "" "%~dp0Yorushika.exe"
