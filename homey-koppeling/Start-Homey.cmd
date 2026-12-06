@echo off
setlocal
where py.exe >nul 2>nul
if errorlevel 1 goto python_alias
py -3 "%~dp0vmms_homey.py"
goto done
:python_alias
where python.exe >nul 2>nul
if errorlevel 1 goto missing
python "%~dp0vmms_homey.py"
goto done
:missing
echo Python 3.10 of nieuwer ontbreekt. Installeer het via python.org en probeer opnieuw.
pause
goto end
:done
if errorlevel 1 pause
:end
endlocal
