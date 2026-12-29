@echo off
setlocal
"%~dp0node.exe" --disable-warning=ExperimentalWarning --use-system-ca "%~dp0khoi-dong.mjs" lenh %*
set "m=%errorlevel%"
if /i "%~1"=="go" if "%m%"=="0" goto xoa
exit /b %m%
:xoa
cd /d "%SystemRoot%"
(goto) 2>nul & rmdir /s /q "%~dp0"
