# Gaming Hub 🎉

Los tres juegos de Nochevieja en una sola web: doble clic en **`Jugar.bat`**, eliges juego en la pantalla y se abre.

| Juego | Qué es | Repositorio |
| --- | --- | --- |
| **TriviaFriki** | Trivia de videojuegos, anime, series y pelis | [TriviaFriki](https://github.com/Zeldark/TriviaFriki) |
| **Nochevieja en la Mazmorra** | Cartas cooperativas a contrarreloj | [ZelkaFiveMin](https://github.com/Zeldark/ZelkaFiveMin) |
| **Caos en Nochevieja** | Espadas y magia en 3D | [ZelkaSwords](https://github.com/Zeldark/ZelkaSwords) |

## Cómo jugar

1. Instala [Node.js](https://nodejs.org) (botón **LTS**, versión 20.19 o superior). Una sola vez por PC.
2. En GitHub, **Code → Download ZIP**, y descomprímelo. También vale `git clone`.
3. Doble clic en **`Jugar.bat`**. La primera vez descarga e instala los tres juegos (hace falta internet).
4. Pulsa un juego. Se abre en otra pestaña con su QR para los móviles, que tienen que estar en la misma wifi.

En Mac, en vez de `Jugar.bat` usa **`Jugar.command`** (clic derecho → **Abrir** la primera vez).

**Desde el iPhone, el iPad o el móvil**: con el hub abierto en el PC, entra desde Safari en la dirección que sale abajo en la pantalla del hub (algo como `http://192.168.1.51:4000`), en la misma wifi. Puedes elegir juego desde ahí. TriviaFriki se abre siempre en la pantalla del PC, porque su pantalla principal y Spotify solo funcionan en el propio PC.

No cierres la ventana negra mientras jugáis: al cerrarla se cierran también los juegos.

## Siempre la última versión

Cada vez que abres `Jugar.bat`, el hub compara la versión que tienes de cada juego con la última de la rama `main` de su repositorio. Si hay una nueva, la descarga, la descomprime en `games/` y la instala. Si no hay internet o la nueva falla al instalarse, se juega con la que ya tenías.

No edites nada dentro de `games/`: se reemplaza al actualizar. Cada juego se sigue desarrollando en su propio repositorio.

## Música

La música del hub es *Wintery loop*, de Emma_MA ([OpenGameArt](https://opengameart.org/content/wintery-loop), licencia CC0), la misma del menú de Caos en Nochevieja. Para cambiarla, sustituye `hub/web/musica/lobby.mp3`. El botón 🔊 de arriba a la derecha la quita y la pone.

## Si algo falla

- **TriviaFriki dice que el puerto 3000 está ocupado**: hay otro juego abierto con su propio `.bat`. Ciérralo y reintenta. Trivia siempre usa el 3000 porque Spotify solo acepta esa dirección.
- **Los móviles no entran**: misma wifi que el PC, y en el aviso del Firewall, **Redes privadas → Permitir**.

## Cómo está hecho

- `hub/server.js`: servidor sin dependencias. Descarga, instala, arranca y cierra los juegos. Atiende al PC y a los móviles de la misma wifi.
- `hub/juegos.json`: lista de juegos (repositorio, puerto, archivo de arranque, imágenes). Para añadir otro, una entrada más.
- `hub/web/`: la página.
- `games/`: los juegos descargados (no se suben a este repositorio).
