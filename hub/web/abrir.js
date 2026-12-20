// Pestaña de espera: pide al hub que arranque el juego y salta a él cuando está listo.
import { pintarBarra } from './barra.js';

const id = location.pathname.split('/').pop();
const $ = (s) => document.querySelector(s);

async function abrir() {
  $('#error').hidden = $('#botones').hidden = true;
  $('#detalle').textContent = 'Abriendo…';
  try {
    const r = await fetch(`/api/abrir/${id}`, { method: 'POST', headers: { 'x-hub': '1' } });
    if (!r.ok) throw new Error('Ese juego no existe.');
    await new Promise((ok) => setTimeout(ok, 150));
    for (;;) {
      const { juegos } = await (await fetch('/api/juegos')).json();
      const j = juegos.find((x) => x.id === id);
      document.title = j.nombre;
      if (!$('#imagen').src) $('#imagen').src = `/${j.imagen}`;
      if (j.estado === 'abierta') return location.replace(j.url);
      if (j.estado === 'error') throw new Error(j.detalle);
      pintarBarra($('#progreso'), j.progreso);
      $('#detalle').textContent = j.detalle || 'Abriendo…';
      await new Promise((ok) => setTimeout(ok, 400));
    }
  } catch (e) {
    pintarBarra($('#progreso'), null);
    $('#detalle').textContent = 'No se ha podido abrir el juego';
    $('#error').textContent = e instanceof TypeError ? 'El hub se ha cerrado. Vuelve a abrir Jugar.bat.' : e.message;
    $('#error').hidden = $('#botones').hidden = false;
  }
}
$('#reintentar').onclick = abrir;
abrir();
