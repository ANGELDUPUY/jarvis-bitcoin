// Historial del valor de la cartera: una foto cada pocos minutos mientras la app está abierta.
// Sirve para dibujar cómo fluctúa tu capital. Funciones puras, sin pantalla ni red.

const MIN = 60000;
const HORA = 60 * MIN;
const DIA = 24 * HORA;
export const CADA_MIN = 5; // no se guarda más de una foto cada 5 minutos
const MANTENER_TODO_H = 48; // con esta resolución se guardan las últimas 48 horas
const MANTENER_HORAS_D = 30; // hasta 30 días, una por hora; después, una por día
const MAXIMO = 3000;
const MAXIMO_EVENTOS = 100;
const finito = (x) => typeof x === "number" && Number.isFinite(x);

export const SERIES = [
  ["total", "Total"], ["acciones", "Acciones"], ["btc", "Bitcoin"], ["pesos", "Pesos"],
];
export const PERIODOS = [
  ["dia", "24 h", DIA], ["semana", "7 días", 7 * DIA], ["mes", "30 días", 30 * DIA], ["todo", "Todo", Infinity],
];

/**
 * Foto del valor de la cartera. Devuelve null si falta algún dato: una foto incompleta dibujaría saltos falsos.
 * `px` guarda el precio de cada activo en ese momento, para poder dibujar su variación.
 */
export function instantanea(v, ahoraMs) {
  if (!v || !v.completo || !(v.total_usd > 0)) return null;
  const px = {};
  for (const p of v.posiciones) if (p.precio > 0) px[p.ticker] = p.precio;
  if (v.bitcoin?.precio > 0) px.BTC = v.bitcoin.precio;
  return {
    t: ahoraMs, total: v.total_usd, acciones: v.acciones.valor, costo: v.acciones.costo,
    btc: v.bitcoin?.valor ?? 0, pesos: v.efectivo.ars_en_usd ?? 0, px,
  };
}

const valida = (p) => p && finito(p.t) && ["total", "acciones", "costo", "btc", "pesos"].every((k) => finito(p[k]) && p[k] >= 0);
const sanearPrecios = (px) => Object.fromEntries(Object.entries(px && typeof px === "object" ? px : {}).filter(([k, v]) => /^[A-Z0-9.]{1,10}$/.test(k) && finito(v) && v > 0));

/** Descarta lo inválido y lo repetido, ordena por fecha. */
export function sanearHistorial(lista) {
  if (!Array.isArray(lista)) return [];
  const limpio = lista.filter(valida).map((p) => ({ t: p.t, total: p.total, acciones: p.acciones, costo: p.costo, btc: p.btc, pesos: p.pesos, px: sanearPrecios(p.px) }));
  limpio.sort((a, b) => a.t - b.t);
  return limpio.filter((p, i) => i === 0 || p.t > limpio[i - 1].t);
}

/**
 * Achica el historial para que no crezca sin fin: últimas 48 horas completas, hasta 30 días una foto por hora
 * (la última de cada hora) y lo anterior una por día. Siempre conserva la foto más reciente.
 */
export function compactar(lista, ahoraMs) {
  const salida = [];
  let clave = null;
  for (const p of sanearHistorial(lista)) {
    const edad = ahoraMs - p.t;
    const k = edad <= MANTENER_TODO_H * HORA ? `t${p.t}` : edad <= MANTENER_HORAS_D * DIA ? `h${Math.floor(p.t / HORA)}` : `d${Math.floor(p.t / DIA)}`;
    if (k === clave) salida[salida.length - 1] = p; // misma hora o día: queda la última
    else salida.push(p);
    clave = k;
  }
  return salida.length > MAXIMO ? salida.slice(salida.length - MAXIMO) : salida;
}

/** Agrega una foto si pasaron al menos 5 minutos desde la anterior (o si se fuerza). Devuelve la lista nueva. */
export function agregarInstantanea(lista, foto, ahoraMs, { forzar = false } = {}) {
  if (!foto || !valida(foto)) return lista;
  const ultima = lista[lista.length - 1];
  if (ultima && (foto.t <= ultima.t || (!forzar && foto.t - ultima.t < CADA_MIN * MIN))) return lista;
  return compactar([...lista, foto], ahoraMs);
}

/** Cuánto dura un período en milisegundos (Infinity para «todo»). */
export const ventanaDe = (clave) => PERIODOS.find(([k]) => k === clave)?.[2] ?? Infinity;

/**
 * Puntos de una serie en un período, listos para el gráfico: [{ t, valor }].
 * `campo` es total, acciones, btc o pesos (valor de tu tenencia), o `px:TICKER` (precio de ese activo).
 */
export function serie(lista, campo, clave, ahoraMs) {
  const ventana = ventanaDe(clave);
  const precio = campo.startsWith("px:") ? campo.slice(3) : null;
  return lista
    .filter((p) => ahoraMs - p.t <= ventana)
    .map((p) => ({ t: p.t, valor: precio ? p.px?.[precio] : p[campo] }))
    .filter((p) => finito(p.valor));
}

// Bitcoin ya viene con su historia de precios (las velas que baja la app), así que su gráfico está completo desde el primer día.
const VELAS_POR_PERIODO = { dia: ["15m", 96, 15 * MIN], semana: ["1h", 168, HORA], mes: ["gatillo", 180, 4 * HORA], todo: ["diario", 365, DIA] };

/** Precio de Bitcoin en un período a partir de las velas ya descargadas (+ el precio actual como último punto). */
export function puntosBtc(velas, clave, ahoraMs, precioAhora) {
  const [marco, cantidad, duracion] = VELAS_POR_PERIODO[clave] ?? VELAS_POR_PERIODO.todo;
  const v = velas?.[marco];
  if (!v?.t?.length) return [];
  const puntos = [];
  for (let i = Math.max(0, v.t.length - cantidad); i < v.t.length; i++) puntos.push({ t: v.t[i] + duracion, valor: v.c[i] }); // al cierre de cada vela
  if (precioAhora > 0 && ahoraMs > puntos[puntos.length - 1].t) puntos.push({ t: ahoraMs, valor: precioAhora });
  return puntos;
}

/** Cambio entre el primer y el último punto, con el mínimo y el máximo del período. */
export function resumenSerie(puntos) {
  if (puntos.length < 2) return null;
  const inicio = puntos[0].valor;
  const fin = puntos[puntos.length - 1].valor;
  const valores = puntos.map((p) => p.valor);
  return { inicio, fin, cambio: fin - inicio, cambio_pct: inicio > 0 ? ((fin - inicio) / inicio) * 100 : null, min: Math.min(...valores), max: Math.max(...valores), desde: puntos[0].t, hasta: puntos[puntos.length - 1].t };
}

// --- Marcas de "cambié la cartera" ---------------------------------------------------------------------

export function sanearEventos(lista) {
  if (!Array.isArray(lista)) return [];
  return lista.filter((e) => e && finito(e.t) && typeof e.texto === "string").map((e) => ({ t: e.t, texto: e.texto.slice(0, 80) })).slice(-MAXIMO_EVENTOS);
}

export function agregarEvento(lista, texto, ahoraMs) {
  return sanearEventos([...lista, { t: ahoraMs, texto }]);
}

/**
 * Pone cada marca sobre la primera foto posterior al cambio (la que ya muestra la cartera nueva), si llegó dentro de
 * los 15 minutos siguientes. Las marcas fuera del período dibujado no aparecen; si dos caen en el mismo punto, se unen.
 */
export function marcasSobrePuntos(eventos, puntos, toleranciaMs = 15 * MIN) {
  const salida = [];
  for (const e of eventos) {
    const elegido = puntos.find((p) => p.t >= e.t && p.t - e.t <= toleranciaMs);
    if (!elegido) continue;
    const previa = salida.find((m) => m.t === elegido.t);
    if (previa) previa.texto = `${previa.texto} · ${e.texto}`;
    else salida.push({ t: elegido.t, texto: e.texto });
  }
  return salida;
}
