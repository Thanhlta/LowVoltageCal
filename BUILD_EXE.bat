@echo off
chcp 65001 >nul
echo ============================================================
echo   DONG GOI LOWVOLTAGECAL THANH FILE .EXE (TAN PHAT LONG)
echo ============================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [LOI] May tinh chua cai Node.js. Tai tai https://nodejs.org/
  pause
  exit /b 1
)

echo [1/5] Dang cai dat thu vien web...
call npm install --legacy-peer-deps
if errorlevel 1 goto :err

echo [2/5] Dang build giao dien LowVoltageCal...
call npm run build
if errorlevel 1 goto :err

echo [3/5] Dang chuan bi thu muc dong goi sach...
call node electron/prepare-app.cjs
if errorlevel 1 goto :err

echo [4/5] Dang cai dat Electron va electron-builder...
call npm install -D --legacy-peer-deps electron@33.4.11 electron-builder@24.13.3
if errorlevel 1 goto :err

echo [5/5] Dang dong goi file .EXE vao thu muc release\ ...
set CSC_IDENTITY_AUTO_DISCOVERY=false
call npx electron-builder --config electron-builder.yml --win --publish never
if errorlevel 1 goto :err

echo.
echo ============================================================
echo   HOAN TAT! Hay mo thu muc "release" de lay file .exe:
echo   - LowVoltageCal-Portable-1.0.0.exe (1 file chay ngay)
echo   - LowVoltageCal-Setup-1.0.0.exe    (bo cai dat Windows)
echo ============================================================
start "" explorer "%~dp0release"
pause
exit /b 0

:err
echo.
echo [LOI] Qua trinh dong goi gap su co. Kiem tra thong bao o tren.
pause
exit /b 1
