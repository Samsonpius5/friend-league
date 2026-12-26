@echo off
cd /d "%~dp0"
echo Friend League is starting. Keep this window open while you use the site.
start "" /b cmd /c "ping -n 3 127.0.0.1 >nul & start http://localhost:3000"
npm start
pause
