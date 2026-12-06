@echo off
cd /d "%~dp0"
where py.exe >nul 2>nul
if errorlevel 1 goto python
py -3 -c "import sys; sys.exit(0 if tuple(sys.version_info[:2]).__ge__((3, 10)) else 1)" >nul 2>nul
if errorlevel 1 goto python
py -3 "%~dp0vmms_victron.py"
goto done
:python
where python.exe >nul 2>nul
if errorlevel 1 goto missing
python -c "import sys; sys.exit(0 if tuple(sys.version_info[:2]).__ge__((3, 10)) else 1)" >nul 2>nul
if errorlevel 1 goto missing
python "%~dp0vmms_victron.py"
goto done
:missing
echo Python 3.10 of nieuwer ontbreekt. Installeer Python via https://www.python.org/downloads/windows/
:done
pause
