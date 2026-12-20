// Barra de progreso compartida por las tarjetas y la pestaña de espera.
export function pintarBarra(caja, progreso) {
  caja.hidden = !progreso;
  if (!progreso) return;
  const barra = caja.querySelector('progress');
  // Sin "value" el navegador la muestra en modo "trabajando".
  if (progreso.porcentaje == null) barra.removeAttribute('value');
  else barra.value = progreso.porcentaje;
  caja.querySelector('span').textContent = progreso.texto;
}
