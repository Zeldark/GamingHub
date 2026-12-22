// Hub de juegos: sirve la web con las tarjetas y arranca o cierra cada juego.
// Sin dependencias: solo Node.js. Los juegos se definen en juegos.json.
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '..');
const WEB = path.join(AQUI, 'web');
const JUEGOS_DIR = path.join(RAIZ, 'games');
const PUERTO_HUB = Number(process.env.HUB_PUERTO) || 4000;
const WINDOWS = process.platform === 'win32';

// estado: pendiente | preparando | lista | arrancando | abierta | error
const juegos = JSON.parse(fs.readFileSync(path.join(AQUI, 'juegos.json'), 'utf8')).map((j) => ({
  ...j,
  dir: path.join(JUEGOS_DIR, j.carpeta),
  estado: 'pendiente',
  detalle: '',
  aviso: '',
  descarga: null, // { bajados, fraccion, inicio } mientras baja el ZIP
  version: null,
  url: null,
  proceso: null,
  preparacion: null,
  apertura: null,
}));

const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
const hijos = new Set();

// ---------- Utilidades ----------

/** Ejecuta un comando y espera a que termine. Si falla, el error lleva las últimas líneas. */
function ejecutar(comando, args, opciones = {}) {
  return new Promise((ok, mal) => {
    const p = spawn(comando, args, { cwd: RAIZ, stdio: ['ignore', 'pipe', 'pipe'], ...opciones });
    hijos.add(p);
    let salida = '';
    const guardar = (d) => { salida = (salida + d).slice(-3000); };
    p.stdout.on('data', guardar);
    p.stderr.on('data', guardar);
    p.on('error', (e) => { hijos.delete(p); mal(e); });
    p.on('close', (codigo) => {
      hijos.delete(p);
      if (codigo === 0) ok(salida);
      else mal(new Error(salida.trim().split('\n').slice(-6).join('\n') || `${comando} terminó con código ${codigo}`));
    });
  });
}
// En Windows npm es un .cmd y necesita shell; los argumentos son siempre fijos.
const npm = (orden, cwd) => ejecutar(`npm ${orden}`, [], { cwd, shell: true });

const sePuedeUsar = (puerto, host) => new Promise((ok) => {
  const s = net.createServer();
  s.once('error', () => ok(false));
  s.listen(puerto, host, () => s.close(() => ok(true)));
});
// Windows deja que dos programas compartan puerto si uno usa IPv4 y el otro IPv6: se miran los dos.
const puertoLibre = async (puerto) => (await sePuedeUsar(puerto, '0.0.0.0')) && (await sePuedeUsar(puerto));

/** ¿Responde en ese puerto la pantalla principal de este juego? */
async function responde(juego, puerto) {
  try {
    const r = await fetch(`http://127.0.0.1:${puerto}${juego.ruta}`, { signal: AbortSignal.timeout(1500) });
    return r.ok && (await r.text()).includes(juego.marca);
  } catch { return false; }
}

// ---------- Versiones: comparar con GitHub, descargar e instalar ----------

const FICHERO_VERSION = '.hub-version';
const versionLocal = (dir) => {
  try { return fs.readFileSync(path.join(dir, FICHERO_VERSION), 'utf8').trim(); } catch { return null; }
};

/** Último commit de main en GitHub. Usa la misma consulta que git, que no tiene el límite de la API. */
async function versionGitHub(juego) {
  const r = await fetch(`https://github.com/${juego.repo}.git/info/refs?service=git-upload-pack`, { signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`GitHub respondió ${r.status}`);
  const sha = (await r.text()).match(/([0-9a-f]{40}) refs\/heads\/main\n/)?.[1];
  if (!sha) throw new Error('GitHub no ha dicho cuál es la última versión');
  return sha;
}

const huella = (dir) => createHash('sha256').update(fs.readFileSync(path.join(dir, 'package-lock.json'))).digest('hex');

/** En Windows el antivirus puede retener una carpeta recién escrita: se reintenta un poco. */
async function mover(de, a) {
  for (let i = 0; ; i++) {
    try { return fs.renameSync(de, a); } catch (e) {
      if (i >= 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      await espera(500);
    }
  }
}

/** Tamaño de cada archivo del juego, o null si GitHub no lo dice (la barra sale entonces sin porcentaje). */
async function tamanos(juego, sha) {
  try {
    const r = await fetch(`https://api.github.com/repos/${juego.repo}/git/trees/${sha}?recursive=1`, { signal: AbortSignal.timeout(10000) });
    const { tree, truncated } = await r.json();
    return r.ok && !truncated ? new Map(tree.filter((f) => f.type === 'blob').map((f) => [f.path, f.size])) : null;
  } catch { return null; }
}

/**
 * Baja el ZIP midiendo el avance. GitHub no dice cuánto ocupa, así que se mira por qué archivo va:
 * cada archivo del ZIP empieza con una cabecera "PK\x03\x04" que lleva su nombre.
 */
async function bajarZip(juego, sha) {
  const porNombre = await tamanos(juego, sha);
  const total = porNombre ? [...porNombre.values()].reduce((a, b) => a + b, 0) : 0;
  const d = { bajados: 0, fraccion: total ? 0 : null, inicio: Date.now() };
  juego.descarga = d;
  try {
    const r = await fetch(`https://codeload.github.com/${juego.repo}/zip/${sha}`);
    if (!r.ok) throw new Error(`GitHub respondió ${r.status} al descargar ${juego.nombre}`);
    const trozos = [];
    let resto = Buffer.alloc(0); // final del trozo anterior, por si una cabecera queda partida
    let hechos = 0;
    let actual = 0;
    for await (const trozo of r.body) {
      trozos.push(trozo);
      d.bajados += trozo.length;
      if (!total) continue;
      const datos = Buffer.concat([resto, trozo]);
      let i = 0;
      let pendiente = Math.max(0, datos.length - 3);
      while ((i = datos.indexOf('PK\x03\x04', i, 'latin1')) !== -1) {
        const fin = i + 30 + (i + 30 <= datos.length ? datos.readUInt16LE(i + 26) : 0);
        if (i + 30 > datos.length || fin > datos.length) { pendiente = i; break; }
        // El nombre lleva delante la carpeta del ZIP ("Juego-sha/").
        const nombre = datos.toString('utf8', i + 30, fin).replace(/^[^/]*\//, '');
        if (porNombre.has(nombre)) {
          hechos += actual;
          actual = porNombre.get(nombre);
          porNombre.delete(nombre);
        }
        i += 4;
      }
      resto = datos.subarray(pendiente);
      d.fraccion = Math.min(hechos / total, 0.99);
    }
    return Buffer.concat(trozos);
  } finally { juego.descarga = null; }
}

/** "62 % · 18,4 de unos 30 MB · quedan 3 s" */
function textoDescarga({ bajados, fraccion, inicio }) {
  const mb = (n) => (n / 1e6).toLocaleString('es-ES', { maximumFractionDigits: 1 });
  // Con muy poco descargado el cálculo sale disparatado: hasta el 5 % solo se enseña lo bajado.
  if (!fraccion || fraccion < 0.05) return `${mb(bajados)} MB`;
  const partes = [`${Math.round(fraccion * 100)} %`, `${mb(bajados)} de unos ${Math.round(bajados / fraccion / 1e6)} MB`];
  const pasados = (Date.now() - inicio) / 1000;
  if (pasados > 1) {
    const s = Math.ceil((pasados * (1 - fraccion)) / fraccion);
    partes.push(s < 60 ? `quedan ${s} s` : `quedan ${Math.ceil(s / 60)} min`);
  }
  return partes.join(' · ');
}

/**
 * Descarga una versión y la deja instalada. Todo se hace en una carpeta aparte y solo se cambia
 * por la actual cuando está completa: si algo falla a medias, la versión anterior sigue intacta.
 */
async function descargar(juego, sha) {
  const tmp = path.join(JUEGOS_DIR, '.tmp', juego.id);
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
  fs.mkdirSync(tmp, { recursive: true });

  juego.detalle = versionLocal(juego.dir) ? 'Descargando la versión nueva…' : 'Descargando el juego…';
  fs.writeFileSync(path.join(tmp, 'juego.zip'), await bajarZip(juego, sha));
  juego.detalle = 'Descomprimiendo…';
  // El tar de Windows sabe abrir ZIP; el de Git no, por eso se usa la ruta completa.
  const tar = WINDOWS ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar';
  await ejecutar(tar, ['-xf', 'juego.zip'], { cwd: tmp });
  const nuevo = path.join(tmp, `${juego.repo.split('/')[1]}-${sha}`);

  // Las librerías solo se reinstalan si han cambiado.
  const viejas = path.join(juego.dir, 'node_modules');
  if (versionLocal(juego.dir) && fs.existsSync(viejas) && huella(juego.dir) === huella(nuevo)) {
    await fs.promises.cp(viejas, path.join(nuevo, 'node_modules'), { recursive: true });
  } else {
    juego.detalle = 'Instalando…';
    await npm('ci --no-audit --no-fund', nuevo);
  }
  if (juego.compilar) {
    juego.detalle = 'Preparando la partida…';
    await npm('run build --silent', nuevo);
  }
  for (const f of juego.conservar ?? []) {
    const actual = path.join(juego.dir, f);
    if (fs.existsSync(actual)) fs.copyFileSync(actual, path.join(nuevo, f));
  }
  fs.writeFileSync(path.join(nuevo, FICHERO_VERSION), sha);

  const anterior = path.join(tmp, 'anterior');
  const habia = fs.existsSync(juego.dir);
  if (habia) await mover(juego.dir, anterior);
  try { await mover(nuevo, juego.dir); } catch (e) {
    if (habia) await mover(anterior, juego.dir);
    throw e;
  }
  // Solo es limpieza: si algo queda retenido, se borra en la próxima descarga.
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); } catch {}
}

/** Deja el juego en su última versión y listo para arrancar. Si falla, se puede volver a intentar. */
function preparar(juego) {
  juego.preparacion ??= (async () => {
    juego.estado = 'preparando';
    juego.detalle = 'Buscando versión nueva…';
    juego.aviso = '';
    const local = versionLocal(juego.dir);
    try {
      const remota = await versionGitHub(juego);
      if (remota !== local) {
        console.log(`  ${juego.nombre}: ${local ? `${local.slice(0, 7)} -> ` : 'descargando '}${remota.slice(0, 7)}`);
        await descargar(juego, remota);
      }
    } catch (e) {
      if (!local) throw e;
      // Sin internet, o con una versión nueva que no se instala, se juega con la que ya había.
      juego.aviso = 'No se ha podido actualizar. Se usa la versión que ya tenías.';
      console.error(`  [!] ${juego.nombre}: no se ha podido actualizar (${e.message}). Se usa la version ${local.slice(0, 7)}.`);
    }
    juego.version = versionLocal(juego.dir);
    juego.estado = 'lista';
    juego.detalle = '';
    console.log(`  [ok] ${juego.nombre} (${juego.version.slice(0, 7)})`);
  })().catch((e) => {
    juego.preparacion = null;
    fallo(juego, e);
    throw e;
  });
  return juego.preparacion;
}

function fallo(juego, e) {
  juego.estado = 'error';
  juego.detalle = e.message;
  console.error(`\n  [!] ${juego.nombre}: ${e.message}\n`);
}

// ---------- Abrir y cerrar ----------

/** enPC: además de arrancarlo, abre el juego en el navegador del PC (si lo pide un móvil). */
function abrir(juego, enPC = false) {
  const mostrar = () => { if (enPC && juego.url) abrirNavegador(juego.url, true); };
  if (juego.estado === 'abierta') return mostrar();
  juego.apertura ??= arrancar(juego)
    .then(mostrar)
    .catch((e) => { if (juego.estado !== 'error') fallo(juego, e); })
    .finally(() => { juego.apertura = null; });
}

async function arrancar(juego) {
  // Si ya estaba abierto con su propio .bat, se usa ese.
  if (await responde(juego, juego.puerto)) return marcarAbierta(juego, juego.puerto);

  await preparar(juego);
  juego.estado = 'arrancando';
  juego.detalle = 'Arrancando…';

  let puerto = juego.puerto;
  while (!(await puertoLibre(puerto))) {
    if (juego.puertoFijo) {
      throw new Error(`El puerto ${puerto} está ocupado por otro programa. Cierra la ventana del otro juego y vuelve a intentarlo.`);
    }
    if (++puerto > juego.puerto + 20) throw new Error('No hay puertos libres.');
  }

  const proceso = spawn(process.execPath, [juego.arranque], {
    cwd: juego.dir,
    env: { ...process.env, PORT: String(puerto), ABRIR: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  hijos.add(proceso);
  juego.proceso = proceso;
  let salida = '';
  let vivo = true;
  const registrar = (d) => { salida = (salida + d).slice(-3000); process.stdout.write(d); };
  proceso.stdout.on('data', registrar);
  proceso.stderr.on('data', registrar);
  proceso.on('error', (e) => { vivo = false; salida += e.message; });
  proceso.on('close', () => {
    vivo = false;
    hijos.delete(proceso);
    if (juego.proceso !== proceso) return; // lo hemos cerrado nosotros
    juego.proceso = null;
    juego.url = null;
    if (juego.estado === 'abierta') fallo(juego, new Error(`El juego se ha cerrado solo.\n${salida.trim().split('\n').slice(-6).join('\n')}`));
  });

  for (let i = 0; i < 60 && vivo; i++) {
    if (await responde(juego, puerto)) {
      if (juego.proceso === proceso) marcarAbierta(juego, puerto);
      return;
    }
    await espera(500);
  }
  if (juego.estado !== 'arrancando') return; // se pulsó Cerrar mientras arrancaba
  juego.proceso = null;
  proceso.kill();
  throw new Error(`El juego no ha arrancado.\n${salida.trim().split('\n').slice(-6).join('\n')}`);
}

function marcarAbierta(juego, puerto) {
  juego.estado = 'abierta';
  juego.detalle = '';
  // Siempre 127.0.0.1: Spotify no acepta "localhost" como dirección de vuelta.
  juego.url = `http://127.0.0.1:${puerto}${juego.ruta}`;
}

function cerrar(juego) {
  const p = juego.proceso;
  if (!p) return;
  juego.proceso = null;
  juego.url = null;
  juego.estado = 'lista';
  juego.detalle = '';
  p.kill();
}

/** Si un juego abierto por fuera (su propio .bat) se cierra, la tarjeta vuelve a su sitio. */
async function revisarExternos() {
  for (const j of juegos) {
    if (j.estado !== 'abierta' || j.proceso || (await responde(j, j.puerto))) continue;
    if (j.estado === 'abierta' && !j.proceso) { j.estado = j.preparacion ? 'lista' : 'pendiente'; j.url = null; }
  }
}

// ---------- Web ----------

const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mp3': 'audio/mpeg', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};
/** IPs de la wifi o red de casa de este PC (las de máquinas virtuales al final). */
const VIRTUALES = /vethernet|virtualbox|vmware|wsl|hyper-v|docker|vbox|loopback|tailscale|zerotier|hamachi/i;
function ipsLocales() {
  const nota = (nombre, ip) => (VIRTUALES.test(nombre) ? 100 : 0) + (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : 2);
  return Object.entries(os.networkInterfaces())
    .flatMap(([nombre, lista]) => (lista ?? [])
      .filter((i) => i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.'))
      .map((i) => ({ nombre, ip: i.address })))
    .sort((a, b) => nota(a.nombre, a.ip) - nota(b.nombre, b.ip))
    .map((i) => i.ip);
}
let puertoHub = PUERTO_HUB;
const esteEquipo = (ip = '') => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip);

/**
 * Lo que ve cada navegador de un juego. "fuera" es un móvil o iPad de la wifi: le damos la dirección
 * del juego con la IP del PC en vez de 127.0.0.1, salvo los juegos que solo se abren en el propio PC.
 */
const publico = (j, fuera = null) => ({
  id: j.id, nombre: j.nombre, descripcion: j.descripcion, imagen: j.imagen,
  estado: j.estado, detalle: j.detalle || j.aviso, version: j.version?.slice(0, 7), cerrable: Boolean(j.proceso),
  soloPC: Boolean(fuera && j.soloPC),
  url: !j.url ? null : !fuera ? j.url : j.soloPC ? null : j.url.replace('127.0.0.1', fuera),
  // porcentaje null = trabajando, pero sin saber cuánto queda (instalar, compilar…)
  progreso: j.estado === 'preparando' || j.estado === 'arrancando'
    ? { porcentaje: j.descarga?.fraccion == null ? null : Math.round(j.descarga.fraccion * 100), texto: j.descarga ? textoDescarga(j.descarga) : '' }
    : null,
});

const servidor = http.createServer((req, res) => {
  const json = (codigo, datos) => {
    res.writeHead(codigo, { 'content-type': TIPOS['.html'].replace('text/html', 'application/json'), 'cache-control': 'no-store' });
    res.end(JSON.stringify(datos));
  };
  // Esta web arranca programas: solo responde a su propia dirección (el PC o su IP en la wifi).
  // Así otra página de internet no puede usarla aunque el navegador esté en la misma red.
  const nombre = (req.headers.host || '').replace(/:\d+$/, '');
  if (!['localhost', '127.0.0.1', ...ipsLocales()].includes(nombre)) return json(403, { error: 'Dirección no permitida' });
  const fuera = esteEquipo(req.socket.remoteAddress) ? null : nombre;
  const verJuego = (j) => publico(j, fuera);

  const ruta = new URL(req.url, 'http://hub').pathname;
  if (ruta === '/api/juegos') {
    const ip = ipsLocales()[0];
    return json(200, { hub: 'GamingHub', wifi: !fuera && ip ? `http://${ip}:${puertoHub}` : null, juegos: juegos.map(verJuego) });
  }

  const accion = ruta.match(/^\/api\/(abrir|cerrar)\/([a-z]+)$/);
  if (accion) {
    // La cabecera impide que otra página web lance juegos por su cuenta.
    if (req.method !== 'POST' || !req.headers['x-hub']) return json(403, { error: 'No permitido' });
    const juego = juegos.find((j) => j.id === accion[2]);
    if (!juego) return json(404, { error: 'No existe ese juego' });
    if (accion[1] === 'cerrar') cerrar(juego);
    // Desde el móvil, los juegos que solo funcionan en el PC se abren en la pantalla del PC.
    else abrir(juego, Boolean(fuera && juego.soloPC));
    return json(200, verJuego(juego));
  }

  const pedido = ruta === '/' ? 'index.html' : /^\/abrir\/[a-z]+$/.test(ruta) ? 'abrir.html' : ruta.slice(1);
  const archivo = path.resolve(WEB, pedido);
  if (!archivo.startsWith(WEB + path.sep)) return json(404, { error: 'No encontrado' });
  fs.readFile(archivo, (e, datos) => {
    if (e) return json(404, { error: 'No encontrado' });
    res.writeHead(200, { 'content-type': TIPOS[path.extname(archivo)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(datos);
  });
});

function abrirNavegador(url, siempre = false) {
  if (process.env.ABRIR !== '1' && !siempre) return;
  const [cmd, args] = WINDOWS ? ['cmd', ['/c', 'start', '', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore' }).on('error', () => console.log(`  Abre ${url} en el navegador.`));
}

const escuchar = (puerto) => new Promise((ok, mal) => {
  servidor.once('error', mal);
  servidor.listen(puerto, '0.0.0.0', () => { servidor.off('error', mal); ok(); });
});

async function iniciar() {
  let puerto = PUERTO_HUB;
  for (;;) {
    try { await escuchar(puerto); break; } catch (e) {
      if (e.code !== 'EADDRINUSE' || puerto > PUERTO_HUB + 20) throw e;
      const otro = await fetch(`http://127.0.0.1:${puerto}/api/juegos`, { signal: AbortSignal.timeout(1500) }).then((r) => r.json()).catch(() => null);
      if (otro?.hub === 'GamingHub') {
        console.log('  El hub ya estaba abierto en otra ventana.');
        return abrirNavegador(`http://127.0.0.1:${puerto}`);
      }
      puerto++;
    }
  }
  puertoHub = puerto;
  const url = `http://127.0.0.1:${puerto}`;
  console.log(`\n  Hub listo: ${url}`);
  for (const ip of ipsLocales().slice(0, 1)) console.log(`  Desde el movil o el iPad (misma wifi): http://${ip}:${puerto}`);
  console.log('  No cierres esta ventana mientras jugais: al cerrarla se cierran los juegos.\n');
  abrirNavegador(url);
  setInterval(() => revisarExternos().catch(() => {}), 5000);
  // Al arrancar se comprueba la versión de todos a la vez; así al pulsar abren enseguida.
  await Promise.all(juegos.map((j) => preparar(j).catch(() => {})));
}

const apagar = () => { for (const p of hijos) p.kill(); process.exit(0); };
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(s, apagar);

await iniciar();
