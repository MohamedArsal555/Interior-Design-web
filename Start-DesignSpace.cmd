@echo off
setlocal
cd /d "%~dp0" || exit /b 1

rem Start the automatic Colab relay once per Windows session.
if exist "backend\gpu_relay.py" if exist "backend\.gpu-relay.json" (
    curl.exe --noproxy "*" --silent --max-time 1 http://127.0.0.1:8091/ >nul 2>&1
    if errorlevel 1 (
        powershell.exe -NoProfile -Command "$root=(Get-Location).Path; $backend=Join-Path $root 'backend'; $py=Join-Path $backend '.venv\Scripts\python.exe'; if(Test-Path -LiteralPath $py){Start-Process -FilePath $py -ArgumentList 'gpu_relay.py' -WorkingDirectory $backend -WindowStyle Hidden}"
    )
)

if /i "%~1"=="backend" goto backend

curl.exe --noproxy "*" --fail --silent --max-time 2 http://127.0.0.1:5173/api/health >nul 2>&1
if not errorlevel 1 (
    start "" "http://127.0.0.1:5173/"
    exit /b 0
)

if not exist "frontend\dist\index.html" (
    pushd "%~dp0frontend" || exit /b 1
    if not exist "node_modules\vite\bin\vite.js" (
        call npm.cmd ci
        if errorlevel 1 goto startup_failed
    )
    call npm.cmd run build
    if errorlevel 1 goto startup_failed
    popd
)

cd /d "%~dp0backend" || exit /b 1
set "DESIGNSPACE_PYTHON=python"
if exist ".venv\Scripts\python.exe" set "DESIGNSPACE_PYTHON=.venv\Scripts\python.exe"
title DesignSpace local server
set "DESIGNSPACE_LOCAL_OPTION="
curl.exe --noproxy "*" --fail --silent --max-time 2 http://127.0.0.1:8000/api/health >nul 2>&1
if not errorlevel 1 set "DESIGNSPACE_LOCAL_OPTION=--site-only"
"%DESIGNSPACE_PYTHON%" -m app.local %DESIGNSPACE_LOCAL_OPTION%
if errorlevel 1 goto startup_failed
exit /b 0

:startup_failed
echo DesignSpace could not start. See the error above.
pause
exit /b 1

:backend
cd /d "%~dp0backend" || exit /b 1
set "DESIGNSPACE_PYTHON=python"
if exist ".venv\Scripts\python.exe" set "DESIGNSPACE_PYTHON=.venv\Scripts\python.exe"
"%DESIGNSPACE_PYTHON%" -m uvicorn app.main:app --host 127.0.0.1 --port 8000
exit /b %errorlevel%
