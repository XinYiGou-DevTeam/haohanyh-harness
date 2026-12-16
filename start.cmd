@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
if not exist "node_modules\.bin\tsx.cmd" (
    call pnpm.cmd install --frozen-lockfile
    if errorlevel 1 goto failed
)
call pnpm.cmd start
if not errorlevel 1 exit /b 0
:failed
pause
exit /b 1
