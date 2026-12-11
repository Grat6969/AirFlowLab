@echo off
rem Starts AirflowLab without a console window. Uses the Python that comes with
rem the AirflowLab-windows.zip download if it's here, else an installed Python.
cd /d "%~dp0"
if exist "%~dp0python\pythonw.exe" (set "PYTHONHOME=" & set "PYTHONPATH=" & start "" "%~dp0python\pythonw.exe" -m airflow_lab %* & exit /b 0)
where pyw >nul 2>nul && (start "" pyw -3 -m airflow_lab %* & exit /b 0)
where pythonw >nul 2>nul && (start "" pythonw -m airflow_lab %* & exit /b 0)
echo Python wasn't found. Download AirflowLabSetup.exe from https://github.com/Grat6969/AirFlowLab/releases/latest
pause
