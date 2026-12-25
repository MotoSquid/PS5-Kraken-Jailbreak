@echo off
setlocal
cd /d "%~dp0"
net session >nul 2>&1
if %errorlevel% neq 0 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
set PY=
where py >nul 2>&1 && set PY=py -3
if "%PY%"=="" (
  where python >nul 2>&1 && set PY=python
)
if "%PY%"=="" (
  echo.
  echo Python 3 is required. Install it from https://www.python.org/downloads/ and run this again.
  echo.
  pause
  exit /b 1
)
%PY% tester_host.py --auto
echo.
pause
