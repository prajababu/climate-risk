@echo off
cd /d "%~dp0"
set "PYTHON=%~dp0.venv\Scripts\python.exe"

if not exist "%PYTHON%" (
    echo Python environment not found!
    pause
    exit /b 1
)

powershell -NoProfile -Command "try { Invoke-WebRequest 'http://127.0.0.1:5000/api/health' -UseBasicParsing -TimeoutSec 2 | Out-Null; exit 0 } catch { exit 1 }"

if errorlevel 1 (
    start "ClimateRisk Backend" "%PYTHON%" "%~dp0backend\app.py"
)

powershell -NoProfile -Command "try { Invoke-WebRequest 'http://127.0.0.1:5501/' -UseBasicParsing -TimeoutSec 2 | Out-Null; exit 0 } catch { exit 1 }"

if errorlevel 1 (
    start "ClimateRisk Frontend" "%PYTHON%" -m http.server 5501 --bind 127.0.0.1 --directory "%~dp0frontend"
)

timeout /t 4 /nobreak >nul
start "" "http://127.0.0.1:5501/"
exit