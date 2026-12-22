// Pestaña de espera: pide al hub que arranque el juego y salta a él cuando está listo.
import { pintarBarra } from './barra.js';

const id = location.pathname.split('/').pop();
const $ = (s) => document.querySelector(s);

async function abrir() {
  $('#error').hidden = $('#botones').hidden = true;
  $('#reintentar').hidden = false;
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
      if (j.estado === 'abierta' && j.soloPC) {
        pintarBarra($('#progreso'), null);
        $('#detalle').textContent = '¡Listo! Está abierto en la pantalla del PC.';
        $('#botones').hidden = false;
        $('#reintentar').hidden = true;
        return;
      }
      if (j.estado === 'abierta') return location.replace(j.url);
      if (j.estado === 'error') throw new Error(j.detalle);
      pintarBarra($('#progreso'), j.progreso);
      $('#detalle').textContent = j.detalle || 'Abriendo…';
      await new Promise((ok) => setTimeout(ok, 400));
    }
  } catch (e) {
    pintarBarra($('#progreso'), null);
    $('#detalle').textContent = 'No se ha podido abrir el juego';
    $('#error').textContent = e instanceof TypeError ? 'No se encuentra el hub. Comprueba que sigue abierto en el PC.' : e.message;
    $('#error').hidden = $('#botones').hidden = false;
  }
}
$('#reintentar').onclick = abrir;
abrir();
