// Datos de mercado directo desde el celular: API pública de Binance (sin clave, con CORS abierto).

const BASE = "https://data-api.binance.vision/api/v3";
// marco del motor -> [intervalo de Binance, cuántas velas pedir]
export const MARCOS = Object.freeze({
  "15m": ["15m", 1000],
  "1h": ["1h", 1000],
  gatillo: ["4h", 1000],
  diario: ["1d", 1000],
  semanal: ["1w", 500],
});

export class ErrorDatos extends Error {}

/** Convierte las velas crudas de Binance en arreglos paralelos y deja solo las ya cerradas. */
export function interpretarVelas(crudo, ahoraMs) {
  if (!Array.isArray(crudo) || !crudo.length) throw new ErrorDatos("Binance devolvió una serie vacía.");
  const salida = { t: [], o: [], h: [], l: [], c: [], v: [] };
  for (const k of crudo) {
    if (!Array.isArray(k) || k.length < 7) throw new ErrorDatos("Binance devolvió velas con un formato inválido.");
    if (Number(k[6]) >= ahoraMs) continue; // la vela en curso todavía no cerró
    const [t, o, h, l, c, v] = [Number(k[0]), Number(k[1]), Number(k[2]), Number(k[3]), Number(k[4]), Number(k[5])];
    if (![t, o, h, l, c, v].every(Number.isFinite) || o <= 0 || h <= 0 || l <= 0 || c <= 0 || v < 0) {
      throw new ErrorDatos("Binance devolvió precios o fechas inválidos.");
    }
    if (h < Math.max(o, c) || l > Math.min(o, c)) throw new ErrorDatos("Las velas contienen máximos o mínimos incoherentes.");
    salida.t.push(t); salida.o.push(o); salida.h.push(h); salida.l.push(l); salida.c.push(c); salida.v.push(v);
  }
  if (!salida.c.length) throw new ErrorDatos("No hay velas cerradas.");
  return salida;
}

export function interpretarTicker(t) {
  const numero = (x) => {
    const n = Number(x);
    if (!Number.isFinite(n)) throw new ErrorDatos("La cotización de Binance no es válida.");
    return n;
  };
  const precio = numero(t.lastPrice);
  if (precio <= 0) throw new ErrorDatos("La cotización de Binance no es válida.");
  return {
    precio,
    cambio_24h_pct: numero(t.priceChangePercent),
    maximo_24h: numero(t.highPrice),
    minimo_24h: numero(t.lowPrice),
    volumen_btc: numero(t.volume),
    volumen_usdt: numero(t.quoteVolume),
    momento: Number(t.closeTime),
  };
}

/** Pide un JSON con reintentos. `servicio` solo cambia el nombre que aparece en los mensajes de error. */
export async function pedirJson(url, { fetchFn, reintentos = 2, esperar, servicio = "Binance" }) {
  let ultimo;
  for (let intento = 0; intento <= reintentos; intento++) {
    try {
      const respuesta = await fetchFn(url, { signal: AbortSignal.timeout(15000) });
      if (respuesta.status === 429 || respuesta.status === 418) {
        throw new ErrorDatos(`${servicio} pidió frenar los pedidos. Probá de nuevo en un minuto.`);
      }
      if (!respuesta.ok) throw new ErrorDatos(`${servicio} respondió HTTP ${respuesta.status}.`);
      return await respuesta.json();
    } catch (error) {
      ultimo = error;
      if (error instanceof ErrorDatos && /frenar/.test(error.message)) break;
      if (intento < reintentos) await esperar(500 * 2 ** intento);
    }
  }
  throw ultimo instanceof ErrorDatos ? ultimo : new ErrorDatos(`No hay conexión con ${servicio}. Revisá tu internet.`);
}

const DURACION = { "15m": 900000, "1h": 3600000, gatillo: 14400000, diario: 86400000, semanal: 604800000 };

/** Agrega al final solo las velas posteriores a la última que ya se tenía y recorta lo más viejo. */
export function fusionarVelas(previo, nuevo, maximo) {
  const ultimo = previo.t[previo.t.length - 1];
  const salida = Object.fromEntries(Object.entries(previo).map(([k, v]) => [k, v.slice()]));
  for (let i = 0; i < nuevo.t.length; i++) {
    if (nuevo.t[i] <= ultimo) continue;
    for (const k of Object.keys(salida)) salida[k].push(nuevo[k][i]);
  }
  const sobran = salida.t.length - maximo;
  if (sobran > 0) for (const k of Object.keys(salida)) salida[k].splice(0, sobran);
  return salida;
}

/**
 * Actualiza lo ya descargado gastando lo mínimo: siempre la cotización; las velas de un marco solo
 * cuando ya pudo cerrar una nueva. Si faltan demasiadas (app cerrada mucho tiempo) vuelve a bajar todo.
 */
export async function refrescarMercado(previo, {
  fetchFn = (...a) => fetch(...a),
  ahoraMs = Date.now(),
  esperar = (ms) => new Promise((r) => setTimeout(r, ms)),
  simbolo = "BTCUSDT",
} = {}) {
  if (!previo) return descargarMercado({ fetchFn, ahoraMs, esperar, simbolo });
  const opciones = { fetchFn, esperar };
  const demasiado = Object.entries(MARCOS).some(([marco, [, limite]]) => {
    const t = previo.velas[marco]?.t;
    return !t?.length || ahoraMs - t[t.length - 1] > 0.9 * limite * DURACION[marco];
  });
  if (demasiado) return descargarMercado({ fetchFn, ahoraMs, esperar, simbolo });
  // Una vela nueva ya pudo cerrar cuando pasó el cierre de la que sigue a la última que se tiene.
  const pendientes = Object.entries(MARCOS).filter(([marco]) => {
    const t = previo.velas[marco].t;
    return ahoraMs >= t[t.length - 1] + 2 * DURACION[marco];
  });
  const [ticker, ...resultados] = await Promise.all([
    pedirJson(`${BASE}/ticker/24hr?symbol=${simbolo}`, opciones).then(interpretarTicker),
    ...pendientes.map(([marco, [intervalo, limite]]) => {
      const desde = previo.velas[marco].t[previo.velas[marco].t.length - 1] + 1;
      return pedirJson(`${BASE}/klines?symbol=${simbolo}&interval=${intervalo}&startTime=${desde}&limit=${Math.min(limite, 1000)}`, opciones).then((crudo) => {
        const hayCerradas = Array.isArray(crudo) && crudo.some((k) => Array.isArray(k) && Number(k[6]) < ahoraMs);
        return [marco, hayCerradas ? fusionarVelas(previo.velas[marco], interpretarVelas(crudo, ahoraMs), limite) : previo.velas[marco]];
      });
    }),
  ]);
  return { velas: { ...previo.velas, ...Object.fromEntries(resultados) }, mercado: ticker, descargado: ahoraMs };
}

/** Baja todos los marcos y la cotización en paralelo. Devuelve velas cerradas y el precio en vivo. */
export async function descargarMercado({
  fetchFn = (...a) => fetch(...a),
  ahoraMs = Date.now(),
  esperar = (ms) => new Promise((r) => setTimeout(r, ms)),
  simbolo = "BTCUSDT",
} = {}) {
  const opciones = { fetchFn, esperar };
  const pedidos = Object.entries(MARCOS).map(([marco, [intervalo, limite]]) =>
    pedirJson(`${BASE}/klines?symbol=${simbolo}&interval=${intervalo}&limit=${limite}`, opciones).then((crudo) => [marco, interpretarVelas(crudo, ahoraMs)]),
  );
  const [ticker, ...marcos] = await Promise.all([pedirJson(`${BASE}/ticker/24hr?symbol=${simbolo}`, opciones).then(interpretarTicker), ...pedidos]);
  return { velas: Object.fromEntries(marcos), mercado: ticker, descargado: ahoraMs };
}
