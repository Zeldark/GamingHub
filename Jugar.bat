@echo off
chcp 65001 >nul
title Gaming Hub
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo  [!] Falta Node.js. Descargalo de https://nodejs.org ^(boton LTS^), instalalo y vuelve a abrir este archivo.
  start "" "https://nodejs.org"
  pause
  exit /b 1
)

echo.
echo  GAMING HUB
echo  Comprobando en GitHub si hay versiones nuevas de los juegos...
echo  La primera vez los descarga todos: hace falta internet y puede tardar unos minutos.
echo  Si Windows pregunta por el Firewall, marca "Redes privadas" y pulsa Permitir.

set ABRIR=1
node hub\server.js
if errorlevel 1 (
  echo.
  echo  [!] Algo ha fallado. Haz una captura de esta ventana y mandasela a Claude.
)
pause
