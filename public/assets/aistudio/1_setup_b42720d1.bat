@echo off
cd /d "%~dp0"
set PYTHONUTF8=1
py -3.12 --version >nul 2>&1
if errorlevel 1 (
  echo Python 3.12 is missing. Get it from https://www.python.org/downloads/ and run this again.
  pause
  exit /b 1
)
if not exist venv py -3.12 -m venv venv
venv\Scripts\python -m pip install --upgrade pip
venv\Scripts\python -m pip install torch==2.14.1 --index-url https://download.pytorch.org/whl/cu126
if errorlevel 1 goto failed
venv\Scripts\python -m pip install -r requirements.txt
if errorlevel 1 goto failed
venv\Scripts\python aris_train.py check
pause
exit /b 0
:failed
echo Setup did not finish. The reason is a few lines up.
pause
exit /b 1
