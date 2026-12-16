
@echo off
setlocal

title WorkTime Tracker

:: Move to project directory
cd /d "%~dp0"

:: Check if server is already running
powershell -NoProfile -Command ^
 "$r = Test-NetConnection 127.0.0.1 -Port 8000 -InformationLevel Quiet; if (-not $r) { Start-Process -WindowStyle Hidden -FilePath 'py' -ArgumentList '-m','http.server','8000','--bind','127.0.0.1' -WorkingDirectory '%~dp0' }"

:: Wait until server responds
powershell -NoProfile -Command ^
 "$ready = $false; for ($i=0; $i -lt 20; $i++) { if (Test-NetConnection 127.0.0.1 -Port 8000 -InformationLevel Quiet) { $ready = $true; break }; Start-Sleep -Milliseconds 500 }; if (-not $ready) { exit 1 }"

if errorlevel 1 (
    echo WorkTime server failed to start.
    pause
    exit /b 1
)

:: Open Chrome
start "" chrome.exe http://localhost:8000

endlocal
exit /b
