@echo off
setlocal enabledelayedexpansion

set "ROOT=%~dp0"
set "PROJECT_NAME=portal-tdm-negocios"

cd /d "%ROOT%"

echo ==========================================
echo Encerrando servicos do %PROJECT_NAME%...
echo ==========================================

for %%P in (3001 3002 5173) do (
  for /f "tokens=5" %%I in ('netstat -ano ^| findstr :%%P ^| findstr LISTENING') do (
    echo Finalizando PID %%I da porta %%P...
    taskkill /PID %%I /F >nul 2>&1
  )
)

timeout /t 2 /nobreak >nul

echo.
echo ==========================================
echo Iniciando backend na porta 3001...
echo ==========================================
start "%PROJECT_NAME%-backend" cmd /k "cd /d \"%ROOT%backend\" && set PORT=3001 && node server.js"

timeout /t 2 /nobreak >nul

echo.
echo ==========================================
echo Iniciando gateway na porta 3002...
echo ==========================================
start "%PROJECT_NAME%-gateway" cmd /k "cd /d \"%ROOT%frontend\gateway\" && set PORT=3002 && node server.js"

timeout /t 2 /nobreak >nul

echo.
echo ==========================================
echo Iniciando frontend Vite...
echo ==========================================
start "%PROJECT_NAME%-frontend" cmd /k "cd /d \"%ROOT%frontend\" && npm run dev -- --host"

echo.
echo ==========================================
echo Servicos iniciados para %PROJECT_NAME%:
echo - Backend:  http://localhost:3001
echo - Gateway:  http://localhost:3002
echo - Frontend: http://localhost:5173
echo ==========================================

endlocal
