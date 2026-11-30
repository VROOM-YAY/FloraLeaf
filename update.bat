@echo off
setlocal
cd /d "%~dp0"

echo ==================================================
echo  FloraLeaf - Build and Package Updater
echo ==================================================

if not exist "node_modules\.bin\vite.cmd" (
  echo [1/3] Restoring node_modules from local cache...
  call npm.cmd install --prefer-offline --no-audit --no-fund
  if errorlevel 1 (
    echo [ERROR] npm install failed.
    pause
    exit /b 1
  )
) else (
  echo [1/3] Dependencies already installed.
)

echo [2/3] Building frontend into dist/...
call npm.cmd run typecheck
if errorlevel 1 (
  echo [ERROR] TypeScript check failed.
  pause
  exit /b 1
)
call npm.cmd run build
if errorlevel 1 (
  echo [ERROR] Vite build failed.
  pause
  exit /b 1
)

if /i "%~1"=="--dist-only" (
  echo [3/3] dist/ updated successfully.
  exit /b 0
)

echo [3/3] Packaging desktop app into release/...
taskkill /f /im FloraLeaf.exe >nul 2>&1
taskkill /f /im FloraLeafSetupUI.exe >nul 2>&1
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\build-setup-ui.ps1"
if errorlevel 1 (
  echo [ERROR] Custom Setup UI build failed.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\build-host.ps1"
if errorlevel 1 (
  echo [ERROR] Desktop app build failed.
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "scripts\build-installer.ps1"
if errorlevel 1 (
  echo [ERROR] Installer build failed.
  pause
  exit /b 1
)

echo ==================================================
echo  Done! Updated files:
echo   - dist\
echo   - release\win-unpacked\FloraLeaf.exe
echo   - release\FloraLeaf Setup.exe
echo ==================================================
if /i not "%~1"=="--ci" pause
