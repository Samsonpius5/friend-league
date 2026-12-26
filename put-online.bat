@echo off
cd /d "%~dp0"
if not exist node_modules\wrangler call npm install
node --env-file-if-exists=.env scripts/put-online.js
pause
