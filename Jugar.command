#!/bin/bash
# Lanzador para Mac (en Windows se usa Jugar.bat)
cd "$(dirname "$0")" || exit 1
echo
echo " GAMING HUB"
if ! command -v node >/dev/null 2>&1; then
  echo " [!] Falta Node.js. Descargalo de https://nodejs.org (boton LTS), instalalo y vuelve a abrir este archivo."
  open "https://nodejs.org"
  read -r -p " Pulsa Enter para cerrar."
  exit 1
fi
echo " Comprobando en GitHub si hay versiones nuevas de los juegos..."
echo " La primera vez los descarga todos: hace falta internet y puede tardar unos minutos."
ABRIR=1 node hub/server.js || echo " [!] Algo ha fallado. Haz una captura de esta ventana y mandasela a Claude."
read -r -p " Pulsa Enter para cerrar."
