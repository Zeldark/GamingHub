// Música de lobby del hub. Los navegadores no dejan sonar nada hasta que se toca la página,
// así que si no puede empezar sola, empieza con el primer clic, toque o tecla.
const audio = new Audio('/musica/lobby.mp3');
audio.loop = true;
audio.volume = 0.35;
const boton = document.querySelector('#musica');
let activada = localStorage.getItem('hub-musica') !== 'no';

function pintar() {
  boton.textContent = activada ? '🔊' : '🔇';
  boton.setAttribute('aria-pressed', String(activada));
  boton.title = activada ? 'Quitar la música' : 'Poner la música';
}

function sonar() {
  if (activada && document.visibilityState === 'visible') audio.play().catch(() => {});
  else audio.pause();
}

boton.addEventListener('click', () => {
  activada = !activada;
  localStorage.setItem('hub-musica', activada ? 'si' : 'no');
  pintar();
  sonar();
});

// Primer gesto en la página: desbloquea el sonido (el clic en el propio botón ya lo gestiona él).
const desbloquear = (e) => {
  if (e.target === boton) return;
  removeEventListener('pointerdown', desbloquear);
  removeEventListener('keydown', desbloquear);
  sonar();
};
addEventListener('pointerdown', desbloquear);
addEventListener('keydown', desbloquear);

// Al abrir un juego se calla; al volver a la pestaña del hub, vuelve a sonar.
document.querySelector('#juegos').addEventListener('click', (e) => { if (e.target.closest('a')) audio.pause(); });
document.addEventListener('visibilitychange', sonar);
// Safari en iPhone guarda la página al ir a un juego y la recupera al volver atrás.
addEventListener('pageshow', sonar);

pintar();
sonar();
