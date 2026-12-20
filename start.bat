@echo off
setlocal
cd /d "%~dp0"
set "PY=.venv\Scripts\python.exe"
if not exist "%PY%" (
  py -3.12 -m venv .venv || goto fail
)
"%PY%" -c "import flask,psutil,pynvml,cheroot,qrcode,pystray,cryptography,PIL" 2>nul
if errorlevel 1 (
  "%PY%" -m pip install --disable-pip-version-check -r requirements.txt || goto fail
)
start "" ".venv\Scripts\pythonw.exe" desktop.py
exit /b
:fail
echo Command Center could not start. Check Python 3.12 and pip above.
pause
exit /b 1
