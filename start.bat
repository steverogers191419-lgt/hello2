@echo off
cd /d "%~dp0"
set VERIQUEST_DEV=1
set VERIQUEST_DESK_IDS=desk@dsce.edu.in
start "VeriQuest Backend" cmd /k "cd /d ""%~dp0veriquest_backend"" && if exist venv\Scripts\python.exe (venv\Scripts\python.exe app.py) else (python app.py)"
start "VeriQuest Frontend" cmd /k "cd /d ""%~dp0..\untitled"" && npm run dev"
echo.
echo Two windows opened (backend + frontend). Keep both open.
echo Then open http://localhost:3000
pause
