// Stop y tamaño de posición. Reglas duras. Port de riesgo.py, operativa.plan_operativo y corto.plan_corto.

const PERFILES = {
  swing: { stop: "diario", multiplicador: 2.5 },
  intradia: { stop: "1h", multiplicador: 2.0 },
};

const piso = (valor, decimales) => Math.floor(valor * 10 ** decimales + 1e-9) / 10 ** decimales;

/** Plan de compra para el gráfico diario (cripto: unidades con 6 decimales, siempre hacia abajo). */
export function planificar(entrada, atr, cartera, riesgo, resistencia = null) {
  if (atr === null || !Number.isFinite(atr) || !Number.isFinite(entrada) || atr <= 0 || entrada <= 0) return null;
  const multiplicador = riesgo.multiplicador_atr_cripto;
  const distancia = multiplicador * atr;
  const stop = entrada - distancia;
  if (stop <= 0) return null;
  const riesgoMaximo = (cartera.capital_usd * cartera.riesgo_por_operacion_pct) / 100;
  const porRiesgo = riesgoMaximo / distancia;
  const porTope = (cartera.capital_usd * cartera.tope_por_activo_pct) / 100 / entrada;
  const unidades = piso(Math.min(porRiesgo, porTope), 6);
  const exposicion = unidades * entrada;
  const riesgoUsd = unidades * distancia;
  return {
    entrada, stop, distancia_stop: distancia, distancia_stop_pct: (distancia / entrada) * 100,
    multiplicador_atr: multiplicador, unidades, exposicion_usd: exposicion,
    exposicion_pct: (exposicion / cartera.capital_usd) * 100, riesgo_usd: riesgoUsd,
    riesgo_pct: (riesgoUsd / cartera.capital_usd) * 100, recortado_por_tope: porRiesgo > porTope,
    objetivo: resistencia, rr: resistencia !== null ? (resistencia - entrada) / distancia : null,
  };
}

/** Plan de compra con comisión y deslizamiento (perfiles swing e intradía y calculadora). */
export function planOperativo(precio, atr, perfil, cfg, stopManual = null) {
  if (!PERFILES[perfil]) throw new Error("Perfil desconocido. Usá swing o intradia.");
  const multiplicador = perfil === "swing" ? cfg.riesgo.multiplicador_atr_cripto : 2.0;
  if (stopManual === null && (atr === null || atr === undefined)) return null;
  const distancia = stopManual !== null ? precio - stopManual : multiplicador * atr;
  if (!Number.isFinite(precio) || !Number.isFinite(distancia) || !(distancia > 0 && distancia < precio)) return null;
  const stop = precio - distancia;
  const comision = cfg.operativa.comision_pct / 100;
  const desliz = cfg.operativa.deslizamiento_pct / 100;
  const riesgoUnidad = distancia + stop * desliz + (precio + stop) * comision;
  const presupuesto = (cfg.cartera.capital_usd * cfg.cartera.riesgo_por_operacion_pct) / 100;
  const techo = (cfg.cartera.capital_usd * cfg.cartera.tope_por_activo_pct) / 100;
  const maximo = Math.min(presupuesto / riesgoUnidad, techo / (precio * (1 + comision)));
  const unidades = Math.floor(maximo * 1e8) / 1e8;
  return {
    perfil, entrada: precio, stop, distancia_stop: distancia, distancia_stop_pct: (distancia / precio) * 100,
    stop_manual: stopManual !== null, unidades,
    exposicion_pct: ((unidades * precio) / cfg.cartera.capital_usd) * 100, exposicion_usdt: unidades * precio,
    riesgo_con_costos: unidades * riesgoUnidad, riesgo_pct: ((unidades * riesgoUnidad) / cfg.cartera.capital_usd) * 100,
    objetivo_1: precio + distancia, objetivo_2: precio + 2 * distancia,
    equilibrio: (((precio * (1 + comision)) / (1 - comision)) / (1 - desliz)),
    comision_pct: cfg.operativa.comision_pct, deslizamiento_pct: cfg.operativa.deslizamiento_pct,
    marco_atr: PERFILES[perfil].stop, multiplicador_atr: multiplicador,
  };
}

export const NOTA_SHORT =
  "Un short en BTC requiere futuros o margen. Jarvis no calcula financiación, liquidación ni comisiones de derivados: el plan es orientativo.";

/** Plan de venta (short): stop arriba, objetivos abajo. */
export function planCorto(precio, atr, multiplicador, cfg, marcoAtr) {
  if (atr === null || !Number.isFinite(atr) || !Number.isFinite(precio) || atr <= 0 || precio <= 0) return null;
  const distancia = multiplicador * atr;
  const stop = precio + distancia;
  const c = cfg.operativa.comision_pct / 100;
  const s = cfg.operativa.deslizamiento_pct / 100;
  const riesgoUnidad = distancia + stop * s + (precio + stop) * c;
  const presupuesto = (cfg.cartera.capital_usd * cfg.cartera.riesgo_por_operacion_pct) / 100;
  const techo = (cfg.cartera.capital_usd * cfg.cartera.tope_por_activo_pct) / 100;
  const unidades = Math.floor(Math.min(presupuesto / riesgoUnidad, techo / (precio * (1 + c))) * 1e8) / 1e8;
  return {
    tipo: "short", entrada: precio, stop, distancia_stop: distancia, distancia_stop_pct: (distancia / precio) * 100,
    unidades, exposicion_usdt: unidades * precio, exposicion_pct: ((unidades * precio) / cfg.cartera.capital_usd) * 100,
    riesgo_con_costos: unidades * riesgoUnidad, riesgo_pct: ((unidades * riesgoUnidad) / cfg.cartera.capital_usd) * 100,
    objetivo_1: precio - distancia, objetivo_2: precio - 2 * distancia,
    equilibrio: (((precio * (1 - c)) / (1 + c)) * (1 - s)) / (1 + s),
    marco_atr: marcoAtr, multiplicador_atr: multiplicador, nota: NOTA_SHORT,
  };
}
