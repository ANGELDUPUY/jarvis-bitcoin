// Precios de la cartera: CEDEAR en dólares (data912, gratis y sin clave) y dólar MEP (dolarapi, gratis y sin clave).
// Los CEDEAR cotizan en BYMA con tres tickers: pesos (SPY), dólar MEP (SPYD) y dólar cable (SPYC). Jarvis usa el D.
import { ErrorDatos, pedirJson } from "./datos.js";

export const URL_CEDEARS = "https://data912.com/live/arg_cedears";
export const URL_MEP = "https://dolarapi.com/v1/dolares/bolsa";
export const CADA_MIN_ABIERTO = 5; // el listado pesa ~130 KB: no se pide cada minuto
export const CADA_MIN_CERRADO = 30;
const ZONA = "America/Argentina/Buenos_Aires";

/** Símbolo del CEDEAR en dólares MEP para un ticker (SPY -> SPYD). */
export const simboloUsd = (ticker) => `${ticker}D`;

const positivo = (x) => (Number.isFinite(x) && x > 0 ? x : null);

/** Precio de referencia de una cotización: el último operado; si no hay, el punto medio entre compra y venta. */
export function precioDe(q) {
  const ultimo = positivo(q?.c);
  if (ultimo !== null) return ultimo;
  const compra = positivo(q?.bid);
  const venta = positivo(q?.ask);
  return compra !== null && venta !== null ? (compra + venta) / 2 : null;
}

/** Toma del listado solo los símbolos pedidos. Devuelve { SIMBOLO: { c, bid, ask, pct } }. */
export function interpretarCedears(crudo, simbolos) {
  if (!Array.isArray(crudo) || crudo.length < 50) throw new ErrorDatos("El listado de CEDEAR llegó vacío o con un formato inesperado.");
  const pedidos = new Set(simbolos);
  const salida = {};
  for (const fila of crudo) {
    if (!pedidos.has(fila?.symbol)) continue;
    salida[fila.symbol] = {
      c: Number(fila.c), bid: Number(fila.px_bid), ask: Number(fila.px_ask), pct: Number.isFinite(Number(fila.pct_change)) ? Number(fila.pct_change) : null,
    };
  }
  return salida;
}

export function interpretarDolar(crudo) {
  const compra = Number(crudo?.compra);
  const venta = Number(crudo?.venta);
  if (!(venta > 0) || !(compra > 0) || venta < compra * 0.5 || venta > compra * 2) throw new ErrorDatos("La cotización del dólar MEP no es válida.");
  return { compra, venta, momento: Date.parse(crudo.fechaActualizacion) || null };
}

/** El mercado de CEDEAR de BYMA opera de lunes a viernes de 11 a 17 (hora argentina). No contempla feriados. */
export function mercadoAbierto(ahoraMs) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: ZONA, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(ahoraMs)).map((x) => [x.type, x.value]));
  if (p.weekday === "Sat" || p.weekday === "Sun") return false;
  const minutos = Number(p.hour) * 60 + Number(p.minute);
  return minutos >= 11 * 60 && minutos < 17 * 60;
}

/**
 * Cuándo cerró la rueda anterior a la última sesión (17:00 hora argentina). Es el punto desde el cual data912 mide la variación
 * del día: con ese cierre y el precio de ahora se dibuja el movimiento del día aunque la app recién empiece a guardar fotos.
 * No contempla feriados.
 */
export function cierreAnteriorMs(ahoraMs) {
  const ART = 3 * 3600000; // UTC-3, sin horario de verano
  const local = new Date(ahoraMs - ART);
  const minutos = local.getUTCHours() * 60 + local.getUTCMinutes();
  let dia = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()); // medianoche argentina, expresada como UTC
  const esHabil = (d) => { const w = new Date(d).getUTCDay(); return w !== 0 && w !== 6; };
  const anterior = (d) => { do { d -= 86400000; } while (!esHabil(d)); return d; };
  // Última sesión que ya abrió: hoy si es día hábil y pasaron las 11; si no, la rueda hábil anterior.
  const sesion = esHabil(dia) && minutos >= 11 * 60 ? dia : anterior(dia);
  return anterior(sesion) + 17 * 3600000 + ART;
}

/** ¿Toca volver a pedir los precios? Cada 5 minutos con el mercado abierto y cada 30 cerrado, o si cambió la lista. */
export function tocaActualizar({ ultimoMs, ahoraMs, simbolosPedidos = [], simbolosTenidos = [], forzar = false }) {
  if (forzar || !ultimoMs) return true;
  const tenidos = new Set(simbolosTenidos);
  if (simbolosPedidos.some((s) => !tenidos.has(s))) return true;
  const minutos = mercadoAbierto(ahoraMs) ? CADA_MIN_ABIERTO : CADA_MIN_CERRADO;
  return ahoraMs - ultimoMs >= minutos * 60000 || ahoraMs < ultimoMs;
}

/**
 * Baja los precios de los tickers pedidos y el dólar MEP. Cada parte falla por separado: si el dólar no responde,
 * los CEDEAR igual se actualizan. Devuelve { cedears, mep, errores } y nunca lanza.
 */
export async function descargarPrecios({ tickers, necesitaDolar = true, fetchFn = (...a) => fetch(...a), esperar = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const opciones = { fetchFn, esperar };
  const simbolos = tickers.map(simboloUsd);
  const [cedears, mep] = await Promise.allSettled([
    tickers.length ? pedirJson(URL_CEDEARS, { ...opciones, servicio: "data912" }).then((c) => interpretarCedears(c, simbolos)) : Promise.resolve({}),
    necesitaDolar ? pedirJson(URL_MEP, { ...opciones, servicio: "dolarapi" }).then(interpretarDolar) : Promise.resolve(null),
  ]);
  const errores = [];
  if (cedears.status === "rejected") errores.push(`Acciones: ${cedears.reason.message}`);
  if (mep.status === "rejected") errores.push(`Dólar: ${mep.reason.message}`);
  return { cedears: cedears.status === "fulfilled" ? cedears.value : null, mep: mep.status === "fulfilled" ? mep.value : null, errores };
}
