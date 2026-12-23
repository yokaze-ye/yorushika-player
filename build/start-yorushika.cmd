@echo off
setlocal
cd /d "%~dp0"
rem Remove the "downloaded from the Internet" mark (Zone.Identifier) from the
rem app files in this folder before starting, so Windows does not treat the
rem freshly extracted exe as an untrusted download. No admin rights needed.
powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "Get-ChildItem -LiteralPath . -File -ErrorAction SilentlyContinue | Where-Object { $_.Extension -in '.exe','.cmd','.bat' } | ForEach-Object { Unblock-File -LiteralPath $_.FullName -ErrorAction SilentlyContinue }" >nul 2>nul
start "" "%~dp0Yorushika.exe"
