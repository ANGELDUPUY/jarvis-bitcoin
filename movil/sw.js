// Guarda la interfaz y el motor para que la app abra sin conexión. Los precios siempre vienen de Binance en vivo.
// Para publicar una versión nueva, subir el número de VERSION: así los celulares se actualizan.
const VERSION = "jarvis-movil-v4";
const ARCHIVOS = [
  "./", "index.html", "movil.css", "app.js", "almacen.js", "alertas.js", "avisos.js", "cartera.js", "datos.js", "entrada.js", "grafico.js", "graficoCartera.js", "historial.js", "precios.js", "seguimiento.js", "vistas.js", "manifest.webmanifest",
  "../html.js", "../iconos.js", "../comunes.js", "../icono.svg", "../icono-192.png", "../icono-512.png",
  "../vendor/lightweight-charts.standalone.production.js",
  "../motor/analisis.js", "../motor/config.js", "../motor/corto.js", "../motor/formato.js", "../motor/indicadores.js", "../motor/lectura.js", "../motor/macro.js",
  "../motor/perfiles.js", "../motor/puntaje.js", "../motor/riesgo.js", "../motor/veredicto.js", "../motor/calendario_macro.json",
];

self.addEventListener("install", (evento) => {
  evento.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(ARCHIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil(caches.keys().then((claves) => Promise.all(claves.filter((c) => c.startsWith("jarvis-movil-") && c !== VERSION).map((c) => caches.delete(c)))).then(() => self.clients.claim()));
});

// Primero la red (para ver siempre la última versión) y, si no hay conexión, lo guardado.
self.addEventListener("fetch", (evento) => {
  const { request } = evento;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return; // Binance no pasa por acá
  evento.respondWith(fetch(request).then((respuesta) => {
    if (respuesta.ok) {
      const copia = respuesta.clone();
      evento.waitUntil(caches.open(VERSION).then((cache) => cache.put(request, copia)));
    }
    return respuesta;
  }).catch(() => caches.match(request, { ignoreSearch: true })));
});

// Al tocar una notificación se abre (o se trae al frente) la app.
self.addEventListener("notificationclick", (evento) => {
  evento.notification.close();
  evento.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((ventanas) => {
    const abierta = ventanas.find((v) => v.url.startsWith(self.registration.scope));
    return abierta ? abierta.focus() : self.clients.openWindow(self.registration.scope);
  }));
});
