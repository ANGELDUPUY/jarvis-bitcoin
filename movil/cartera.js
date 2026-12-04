// Cartera de acciones (CEDEAR en dólares) y efectivo: cuentas puras, sin pantalla ni red.
// Costo de cada compra = lo que pagaste en total (con comisión) si lo cargás; si no, cantidad × precio sin comisiones.
// Es un seguimiento informativo: no es una recomendación de inversión.
import { leerNumero } from "./entrada.js";
import { precioDe, simboloUsd } from "./precios.js";

const finito = (x) => typeof x === "number" && Number.isFinite(x);
const TICKER = /^[A-Z][A-Z0-9.]{0,9}$/;
const MONEDAS = { USD: "usd", ARS: "ars", USDT: "usdt" };

export class ErrorCartera extends Error {}

export const carteraVacia = () => ({ siguiente_id: 1, compras: [], efectivo: { usd: 0, ars: 0, usdt: 0, btc: 0 } });

export function normalizarTicker(texto) {
  const t = String(texto ?? "").trim().toUpperCase();
  if (!TICKER.test(t)) throw new ErrorCartera("El ticker debe ser letras y números, por ejemplo SPY o NVDA (sin la D final).");
  return t;
}

/** Valida y completa una compra. `total` es lo pagado con comisión (opcional). */
export function crearCompra({ ticker, cantidad, precio, total = null, fechaMs }, ahoraMs, id) {
  const t = normalizarTicker(ticker);
  if (!finito(cantidad) || cantidad <= 0) throw new ErrorCartera("La cantidad debe ser mayor que cero.");
  if (!finito(precio) || precio <= 0) throw new ErrorCartera("El precio unitario debe ser mayor que cero.");
  if (total !== null && (!finito(total) || total <= 0)) throw new ErrorCartera("El total pagado debe ser mayor que cero (o dejalo vacío).");
  const base = cantidad * precio;
  if (total !== null && (total < base * 0.9 || total > base * 1.1)) {
    throw new ErrorCartera(`El total (${total}) no coincide con cantidad × precio (${Math.round(base * 100) / 100}): revisá los números.`);
  }
  const fecha = fechaMs ?? ahoraMs;
  if (!finito(fecha) || fecha > ahoraMs + 60000) throw new ErrorCartera("La fecha de compra no puede estar en el futuro.");
  return { id, ticker: t, fecha, cantidad, precio, total: total ?? base, total_estimado: total === null };
}

/**
 * Reconstruye una cartera guardada o importada. Con `estricto` lanza ante cualquier dato inválido (para copias de
 * seguridad); sin `estricto` descarta lo dañado y conserva el resto (para lo que ya estaba guardado en el celular).
 */
export function sanearCartera(cruda, { estricto = false } = {}) {
  const salida = carteraVacia();
  if (cruda === undefined || cruda === null) return salida;
  if (typeof cruda !== "object" || !Array.isArray(cruda.compras)) {
    if (estricto) throw new ErrorCartera("La cartera de la copia tiene un formato inválido.");
    return salida;
  }
  for (const c of cruda.compras) {
    const valida = c && finito(c.id) && finito(c.fecha) && finito(c.cantidad) && c.cantidad > 0 && finito(c.precio) && c.precio > 0 &&
      finito(c.total) && c.total > 0 && TICKER.test(String(c.ticker));
    if (!valida) {
      if (estricto) throw new ErrorCartera("La copia tiene compras con datos inválidos; no se importó nada.");
      continue;
    }
    salida.compras.push({ id: c.id, ticker: c.ticker, fecha: c.fecha, cantidad: c.cantidad, precio: c.precio, total: c.total, total_estimado: Boolean(c.total_estimado) });
  }
  for (const moneda of Object.keys(salida.efectivo)) {
    const v = cruda.efectivo?.[moneda];
    if (v === undefined) continue;
    if (finito(v) && v >= 0) salida.efectivo[moneda] = v;
    else if (estricto) throw new ErrorCartera("La copia tiene saldos inválidos; no se importó nada.");
  }
  const ids = salida.compras.map((c) => c.id);
  salida.siguiente_id = Math.max(finito(cruda.siguiente_id) ? cruda.siguiente_id : 1, (ids.length ? Math.max(...ids) : 0) + 1);
  return salida;
}

/** Bitcoin se carga como una compra más con el ticker BTC, pero se valúa con el precio de Binance y no con un CEDEAR. */
export const TICKER_BTC = "BTC";
export const esBitcoin = (ticker) => ticker === TICKER_BTC;

/** Tickers de acciones (CEDEAR) de la cartera, sin Bitcoin: son los que hay que pedir a data912. */
export const tickersDeAcciones = (cartera) => [...new Set(cartera.compras.filter((c) => !esBitcoin(c.ticker)).map((c) => c.ticker))];

/** Agrupa las compras por ticker: cantidad total, costo total y precio promedio. */
export function agrupar(compras) {
  const mapa = new Map();
  for (const c of compras) {
    const g = mapa.get(c.ticker) ?? { ticker: c.ticker, cantidad: 0, costo: 0, costo_estimado: false, compras: [] };
    g.cantidad += c.cantidad;
    g.costo += c.total;
    g.costo_estimado ||= c.total_estimado;
    g.compras.push(c);
    mapa.set(c.ticker, g);
  }
  return [...mapa.values()].map((g) => ({ ...g, promedio: g.costo / g.cantidad })).sort((a, b) => b.costo - a.costo);
}

/**
 * Bitcoin = las compras con precio cargado (BTC) + la tenencia sin precio de compra (efectivo.btc).
 * El resultado (ganancia o pérdida) se calcula solo sobre las compras con precio: no se inventa un costo para el resto.
 */
function valuarBitcoin(cartera, mercado, faltan) {
  const lotes = cartera.compras.filter((c) => esBitcoin(c.ticker));
  const sinCosto = cartera.efectivo.btc;
  const cantLotes = lotes.reduce((s, c) => s + c.cantidad, 0);
  const cantidad = cantLotes + sinCosto;
  if (!(cantidad > 0)) return null;
  const costo = lotes.reduce((s, c) => s + c.total, 0);
  const precio = mercado.btc > 0 ? mercado.btc : null;
  if (precio === null) faltan.push("precio de BTC");
  const valor = precio === null ? null : cantidad * precio;
  const valorLotes = precio === null ? null : cantLotes * precio;
  const pct = finito(mercado.btc_pct) ? mercado.btc_pct : null;
  const valorAyer = valor !== null && pct !== null ? valor / (1 + pct / 100) : null;
  return {
    ticker: TICKER_BTC, tipo: "cripto", cantidad, cantidad_sin_costo: sinCosto, cantidad_con_costo: cantLotes, costo, costo_estimado: lotes.some((c) => c.total_estimado),
    promedio: cantLotes > 0 ? costo / cantLotes : null, precio, valor,
    pnl: valorLotes === null || cantLotes === 0 ? null : valorLotes - costo,
    pnl_pct: valorLotes === null || cantLotes === 0 ? null : ((valorLotes - costo) / costo) * 100,
    var_dia_pct: pct, pnl_dia: valorAyer === null ? null : valor - valorAyer, compras: lotes, peso_total_pct: null,
  };
}

/**
 * Valúa la cartera.
 * mercado = { cedears: { SPYD: { c, bid, ask, pct } }, mep: { venta } | null, btc: precio | null, btc_pct: variación 24 h | null }
 * Si falta un dato (precio de un CEDEAR, dólar o BTC) lo marca en `faltan` y deja ese renglón sin valor, sin inventar nada.
 */
export function valuar(cartera, mercado) {
  const faltan = [];
  const posiciones = agrupar(cartera.compras.filter((c) => !esBitcoin(c.ticker))).map((g) => {
    const q = mercado.cedears?.[simboloUsd(g.ticker)];
    const precio = precioDe(q);
    if (precio === null) faltan.push(`precio de ${g.ticker}`);
    const valor = precio === null ? null : g.cantidad * precio;
    const pct = finito(q?.pct) ? q.pct : null;
    const valorAyer = valor !== null && pct !== null ? valor / (1 + pct / 100) : null;
    return {
      ticker: g.ticker, tipo: "accion", cantidad: g.cantidad, costo: g.costo, promedio: g.promedio, costo_estimado: g.costo_estimado, compras: g.compras,
      precio, valor, pnl: valor === null ? null : valor - g.costo, pnl_pct: valor === null ? null : ((valor - g.costo) / g.costo) * 100,
      var_dia_pct: pct, pnl_dia: valorAyer === null ? null : valor - valorAyer, peso_pct: null,
    };
  });

  const conPrecio = posiciones.filter((p) => p.valor !== null);
  const costoTotal = posiciones.reduce((s, p) => s + p.costo, 0);
  const costoConPrecio = conPrecio.reduce((s, p) => s + p.costo, 0);
  const valorAcciones = conPrecio.reduce((s, p) => s + p.valor, 0);
  const diaUsd = conPrecio.reduce((s, p) => s + (p.pnl_dia ?? 0), 0);
  const acciones = {
    costo: costoTotal, valor: valorAcciones, incompleto: conPrecio.length < posiciones.length,
    pnl: valorAcciones - costoConPrecio, pnl_pct: costoConPrecio > 0 ? ((valorAcciones - costoConPrecio) / costoConPrecio) * 100 : null,
    dia_usd: diaUsd, dia_pct: valorAcciones - diaUsd > 0 ? (diaUsd / (valorAcciones - diaUsd)) * 100 : null,
  };
  for (const p of posiciones) p.peso_pct = p.valor !== null && valorAcciones > 0 ? (p.valor / valorAcciones) * 100 : null;

  const bitcoin = valuarBitcoin(cartera, mercado, faltan);
  const e = cartera.efectivo;
  const arsEnUsd = e.ars > 0 ? (mercado.mep?.venta > 0 ? e.ars / mercado.mep.venta : null) : 0;
  if (arsEnUsd === null) faltan.push("dólar MEP");
  const efectivo = { usd: e.usd, ars: e.ars, ars_en_usd: arsEnUsd, usdt: e.usdt, mep_venta: mercado.mep?.venta ?? null };

  const partes = [
    ["acciones", "Acciones (CEDEAR)", valorAcciones], ["btc", "Bitcoin", bitcoin?.valor ?? 0], ["usd", "Dólares para acciones", e.usd],
    ["ars", "Pesos", arsEnUsd], ["usdt", "USDT", e.usdt],
  ];
  const total = partes.reduce((s, [, , v]) => s + (v ?? 0), 0);
  const distribucion = partes.filter(([, , v]) => v !== null && v > 0).map(([clave, etiqueta, usd]) => ({ clave, etiqueta, usd, pct: total > 0 ? (usd / total) * 100 : 0 }));
  for (const p of posiciones) p.peso_total_pct = p.valor !== null && total > 0 ? (p.valor / total) * 100 : null;
  if (bitcoin) bitcoin.peso_total_pct = bitcoin.valor !== null && total > 0 ? (bitcoin.valor / total) * 100 : null;
  return { posiciones, bitcoin, acciones, efectivo, total_usd: total, distribucion, faltan: [...new Set(faltan)], completo: faltan.length === 0 };
}

/**
 * «¿Y si compro?»: cómo quedaría el reparto si se compra esto con el saldo en dólares. Es solo un cálculo: no guarda nada.
 * Si el CEDEAR ya tiene precio de mercado, el valor "después" usa ese precio; si no, usa el precio escrito.
 */
export function simularCompra(cartera, mercado, { ticker, cantidad, precio }, ahoraMs) {
  const compra = crearCompra({ ticker, cantidad, precio }, ahoraMs, -1);
  const simbolo = simboloUsd(compra.ticker);
  const antes = valuar(cartera, mercado);
  const saldo = cartera.efectivo.usd;
  const excede = compra.total > saldo + 1e-9;
  // Si el saldo no alcanza, se simula lo que sí alcanza (CEDEAR enteros): comprar sin plata inflaría el total.
  let simulada = compra;
  if (excede) {
    const posibles = Math.floor(saldo / precio + 1e-9);
    simulada = posibles >= 1 ? crearCompra({ ticker, cantidad: posibles, precio }, ahoraMs, -1) : null;
  }
  const hipotetica = structuredClone(cartera);
  if (simulada) {
    hipotetica.compras.push(simulada);
    hipotetica.efectivo.usd = Math.max(0, saldo - simulada.total);
  }
  const conPrecio = mercado.cedears?.[simbolo] ? mercado : { ...mercado, cedears: { ...mercado.cedears, [simbolo]: { c: precio, bid: precio, ask: precio, pct: null } } };
  const despues = valuar(hipotetica, conPrecio);
  return {
    compra, simulada, costo: compra.total, excede_saldo: excede, falta: Math.max(0, compra.total - saldo),
    antes, despues, precio_de_mercado: Boolean(mercado.cedears?.[simbolo]),
  };
}

// --- Importar desde texto ---------------------------------------------------------------------------------

/**
 * Lee una cartera escrita a mano. Una línea por dato (las que empiezan con # se ignoran):
 *   SPY 100 13,02 1309,88      ticker, cantidad, precio unitario y (opcional) total pagado con comisión
 *   efectivo USD 14800         también ARS o USDT
 *   BTC 0,0179 55896,33 1000   una compra de Bitcoin: cantidad, precio unitario y (opcional) lo que pagaste en total
 *   BTC 0,0289                 Bitcoin que ya tenías, sin precio de compra (no entra en el resultado)
 *   BTC USD 1759,86            o su valor en dólares (se convierte al precio del momento)
 */
export function leerTexto(texto) {
  const compras = [];
  const efectivo = {};
  const errores = [];
  String(texto ?? "").split(/\r?\n/).forEach((cruda, i) => {
    const linea = cruda.replace(/#.*/, "").trim();
    if (!linea) return;
    const partes = linea.split(/\s+/);
    const falla = (motivo) => errores.push({ linea: i + 1, texto: cruda.trim(), motivo });
    const cabeza = partes[0].toUpperCase();
    try {
      if (/^(EFECTIVO|CASH|SALDO)$/.test(cabeza)) {
        const moneda = MONEDAS[(partes[1] || "").toUpperCase()];
        const monto = leerNumero(partes.slice(2).join(""));
        if (!moneda || !(monto >= 0)) return falla("Escribí «efectivo USD 14800» (también ARS o USDT).");
        efectivo[moneda] = monto;
      } else if (cabeza === "BTC" && partes.length <= 2) {
        const btc = leerNumero(partes[1]);
        if (!(btc >= 0)) return falla("Escribí «BTC 0,0289» (cantidad) o «BTC 0,0179 55896,33 1000» (compra con precio).");
        efectivo.btc = btc;
      } else if (cabeza === "BTC" && (partes[1] || "").toUpperCase() === "USD") {
        const usd = leerNumero(partes.slice(2).join(""));
        if (!(usd >= 0)) return falla("Escribí «BTC USD 1759,86».");
        efectivo.btc_usd = usd;
      } else {
        // Compra: TICKER cantidad precio [total]. Con BTC es una compra de Bitcoin con su precio de entrada.
        if (partes.length < 3 || partes.length > 4) return falla("Escribí: TICKER cantidad precio [total pagado]. Ejemplo: SPY 100 13,02 1309,88");
        const [cantidad, precio] = [leerNumero(partes[1]), leerNumero(partes[2])];
        const total = partes[3] === undefined ? null : leerNumero(partes[3]);
        if (Number.isNaN(cantidad) || Number.isNaN(precio) || Number.isNaN(total)) return falla("No entendí uno de los números.");
        compras.push({ ticker: cabeza, cantidad, precio, total });
      }
    } catch (error) {
      falla(error.message);
    }
  });
  return { compras, efectivo, errores };
}
