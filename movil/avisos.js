// Cómo se entera la persona: cartel en pantalla, vibración, sonido y notificación del sistema.
// Cuanto más alta la prioridad (3 normal, 4 alta, 5 máxima), más fuerte y más larga la señal.
// Todo funciona solo con la app abierta: Android no deja vigilar con la app cerrada sin un servidor.

const VIBRACION = { 2: [120], 3: [250], 4: [250, 120, 250], 5: [500, 150, 500, 150, 500] };
const PITIDOS = { 2: 0, 3: 1, 4: 2, 5: 3 };
let contexto = null;

/** Hay que activar el audio con un toque de la persona; se llama en el primer toque. */
export function desbloquearAudio() {
  try {
    contexto ??= new (window.AudioContext || window.webkitAudioContext)();
    if (contexto.state === "suspended") contexto.resume();
  } catch { /* sin audio: queda la vibración y el cartel */ }
}

function sonar(prioridad) {
  const cantidad = PITIDOS[prioridad] ?? 1;
  if (!contexto || !cantidad) return;
  for (let i = 0; i < cantidad; i++) {
    const inicio = contexto.currentTime + i * 0.28;
    const oscilador = contexto.createOscillator();
    const volumen = contexto.createGain();
    oscilador.frequency.value = 600 + 140 * prioridad; // más agudo cuanto más urgente
    volumen.gain.setValueAtTime(0.0001, inicio);
    volumen.gain.exponentialRampToValueAtTime(0.25, inicio + 0.02);
    volumen.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.2);
    oscilador.connect(volumen).connect(contexto.destination);
    oscilador.start(inicio);
    oscilador.stop(inicio + 0.22);
  }
}

function vibrar(prioridad) {
  try { navigator.vibrate?.(VIBRACION[prioridad] || VIBRACION[3]); } catch { /* algunos navegadores no vibran */ }
}

export const permisoNotificaciones = () => (typeof Notification === "undefined" ? "no-disponible" : Notification.permission);

export async function pedirPermiso() {
  if (typeof Notification === "undefined") return "no-disponible";
  try { return await Notification.requestPermission(); } catch { return Notification.permission; }
}

async function notificarSistema(aviso) {
  if (permisoNotificaciones() !== "granted") return false;
  const opciones = {
    body: aviso.mensaje, tag: `${aviso.titulo}`.slice(0, 60), renotify: true,
    icon: "../icono-192.png", badge: "../icono-192.png", vibrate: VIBRACION[aviso.prioridad] || VIBRACION[3],
    requireInteraction: aviso.prioridad >= 5, silent: false,
  };
  try {
    const registro = await navigator.serviceWorker?.getRegistration();
    if (registro) { await registro.showNotification(aviso.titulo, opciones); return true; }
    new Notification(aviso.titulo, opciones); // escritorio
    return true;
  } catch {
    return false;
  }
}

/** Muestra un aviso en todas las formas disponibles. `mostrarCartel` pinta el cartel dentro de la app. */
export async function emitir(aviso, mostrarCartel) {
  mostrarCartel(aviso);
  vibrar(aviso.prioridad);
  sonar(aviso.prioridad);
  await notificarSistema(aviso);
}

// --- Pantalla encendida -------------------------------------------------------------------------

let candado = null;
export const pantallaEncendidaDisponible = () => "wakeLock" in navigator;

export async function mantenerPantalla(activar) {
  try {
    if (activar) {
      candado = await navigator.wakeLock.request("screen");
      candado.addEventListener("release", () => { candado = null; });
    } else {
      await candado?.release();
      candado = null;
    }
    return true;
  } catch {
    candado = null;
    return false; // el celular puede negarlo con poca batería
  }
}

export const pantallaEncendida = () => candado !== null;
