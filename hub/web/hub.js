import { pintarBarra } from './barra.js';

const TEXTOS = { pendiente: 'En cola', preparando: 'Preparando…', lista: 'Jugar', arrancando: 'Arrancando…', abierta: 'Volver al juego', error: 'Reintentar' };
const contenedor = document.querySelector('#juegos');
const aviso = document.querySelector('#aviso');
const pie = document.querySelector('#wifi');
const tarjetas = new Map();

function crear(j) {
  const art = document.createElement('article');
  art.innerHTML = `
    <a target="juego-${j.id}" href="/abrir/${j.id}">
      <div class="imagen"><img alt=""></div>
      <div class="panel">
        <h2></h2><p class="descripcion"></p><span class="jugar"></span><small role="status"></small>
        <div class="progreso" hidden><progress max="100" aria-label="Progreso"></progress><span></span></div>
      </div>
    </a>
    <button class="cerrar" type="button" hidden>Cerrar juego</button>`;
  art.querySelector('img').src = `/${j.imagen}`;
  art.querySelector('h2').textContent = j.nombre;
  art.querySelector('.descripcion').textContent = j.descripcion;
  art.querySelector('.cerrar').onclick = async () => {
    if (!confirm(`¿Cerrar ${j.nombre}? Se corta la partida en curso.`)) return;
    await fetch(`/api/cerrar/${j.id}`, { method: 'POST', headers: { 'x-hub': '1' } });
    refrescar();
  };
  contenedor.append(art);
  return art;
}

async function refrescar() {
  let trabajando = false;
  try {
    const { juegos, wifi } = await (await fetch('/api/juegos')).json();
    aviso.hidden = true;
    pie.hidden = !wifi;
    if (wifi) pie.querySelector('strong').textContent = wifi;
    for (const j of juegos) {
      if (!tarjetas.has(j.id)) tarjetas.set(j.id, crear(j));
      const art = tarjetas.get(j.id);
      art.dataset.estado = j.estado;
      art.querySelector('.jugar').textContent = TEXTOS[j.estado];
      art.querySelector('small').textContent = j.estado === 'error' ? 'Algo ha fallado. Pulsa para verlo.'
        : j.detalle || (j.soloPC ? 'Se abre en la pantalla del PC' : '');
      pintarBarra(art.querySelector('.progreso'), j.progreso);
      trabajando ||= Boolean(j.progreso);
      art.title = j.version ? `Versión ${j.version}` : '';
      art.querySelector('.cerrar').hidden = !j.cerrable;
    }
  } catch { aviso.hidden = false; }
  return trabajando;
}

// Mientras se descarga algo se pregunta más a menudo, para que la barra avance fluida.
(async () => {
  for (;;) {
    const trabajando = await refrescar();
    await new Promise((ok) => setTimeout(ok, trabajando ? 300 : 1500));
  }
})();
