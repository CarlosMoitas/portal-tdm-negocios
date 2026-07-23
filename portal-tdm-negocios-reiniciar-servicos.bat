@echo off
setlocal

set "ROOT=%~dp0"
set "PROJECT_NAME=portal-tdm-negocios"

cd /d "%ROOT%"

echo ==========================================
echo Reiniciando servicos do %PROJECT_NAME%...
echo ==========================================

for %%P in (3001 3002 5173) do (
  for /f "tokens=5" %%I in ('netstat -ano ^| findstr :%%P ^| findstr LISTENING') do (
    echo Encerrando PID %%I da porta %%P...
    taskkill /PID %%I /F >nul 2>&1
  )
)

timeout /t 3 /nobreak >nul

echo.
echo ==========================================
echo Subindo backend...
echo ==========================================
start "%PROJECT_NAME%-backend" powershell -NoExit -Command "cd '%ROOT%backend'; $env:PORT='3001'; node server.js"

timeout /t 2 /nobreak >nul

echo.
echo ==========================================
echo Subindo gateway...
echo ==========================================
start "%PROJECT_NAME%-gateway" powershell -NoExit -Command "cd '%ROOT%frontend/gateway'; $env:PORT='3002'; node server.js"

timeout /t 2 /nobreak >nul

echo.
echo ==========================================
echo Subindo frontend...
echo ==========================================
start "%PROJECT_NAME%-frontend" cmd /k "cd /d \"%ROOT%frontend\" && npm run dev -- --host"

echo.
echo ==========================================
echo Reinicio concluido.
echo - Backend:  http://localhost:3001
echo - Gateway:  http://localhost:3002
echo - Frontend: http://localhost:5173
echo ==========================================

endlocal
