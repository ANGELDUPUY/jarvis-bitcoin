// Perfil intradía (4h / 1h / 15m), compra y venta. Port de MotorPerfiles en src/jarvis/operativa.py.
import { adx, atr, ema, macd, rsi } from "./indicadores.js";
import { avisosCalendario, eventosProximos } from "./macro.js";
import { planCorto, planOperativo } from "./riesgo.js";

const NAN = Number.NaN;
const n = (x) => (x === null || x === undefined ? NAN : x);

/** Indicadores de cada vela de una serie, con NaN donde falta historia (así las comparaciones dan falso). */
export function prepararTabla(velas) {
  const { o, h, l, c, v } = velas;
  const total = c.length;
  const e20 = ema(c, 20);
  const e50 = ema(c, 50);
  const e200 = ema(c, 200);
  const r = rsi(c, 14);
  const a = atr(h, l, c, 14);
  const dx = adx(h, l, c, 14);
  const hist = macd(c).hist;
  const filas = new Array(total);
  for (let i = 0; i < total; i++) {
    let max20 = NAN, max55 = NAN, min20 = NAN, min55 = NAN, ratio = NAN;
    if (i >= 20) {
      max20 = -Infinity; min20 = Infinity;
      let sumaVol = 0;
      for (let j = i - 20; j < i; j++) { max20 = Math.max(max20, h[j]); min20 = Math.min(min20, l[j]); sumaVol += v[j]; }
      ratio = v[i] / (sumaVol / 20);
    }
    if (i >= 55) {
      max55 = -Infinity; min55 = Infinity;
      for (let j = i - 55; j < i; j++) { max55 = Math.max(max55, h[j]); min55 = Math.min(min55, l[j]); }
    }
    filas[i] = {
      cierre: c[i], apertura: o[i], ema20: n(e20[i]), ema50: n(e50[i]), ema200: n(e200[i]), rsi: n(r[i]), atr: n(a[i]),
      adx: n(dx.adx[i]), macd: n(hist[i]), macd_previo: i > 0 ? n(hist[i - 1]) : NAN,
      max20_previo: max20, max55_previo: max55, min20_previo: min20, min55_previo: min55, ratio_volumen: ratio,
      cruce_ema20: i > 0 && c[i - 1] <= n(e20[i - 1]) && c[i] > n(e20[i]),
      cruce_bajo_ema20: i > 0 && c[i - 1] >= n(e20[i - 1]) && c[i] < n(e20[i]),
    };
  }
  return filas;
}

const puntajeCuenta = (cumpleContexto, cumple1h, restantes) =>
  Math.round((2 * Number(cumpleContexto) + 2 * Number(cumple1h) + restantes.reduce((s, x) => s + Number(x), 0) * 2) * 10) / 10;

const sinDatos = (precio, texto) => ({ veredicto: "SIN_DATOS", puntaje: null, atr: null, precio: precio || 0, faltantes: [texto], motivos: [] });

function tablasIntradia(velas15, velas1h, velas4h) {
  return { g: prepararTabla(velas15), h: prepararTabla(velas1h), c: prepararTabla(velas4h) };
}

/** Lectura intradía de compra o venta con la última vela cerrada de cada marco. */
export function evaluarIntradia(lado, tablas, cfg, ahoraMs, calendario, precioActual) {
  const ultimo = (t) => t[t.length - 1];
  if (tablas.c.length <= 200 || tablas.h.length <= 200 || tablas.g.length <= 55) {
    return sinDatos(precioActual, "Faltan 200 velas horarias para el perfil intradía.");
  }
  const g = ultimo(tablas.g);
  const h = ultimo(tablas.h);
  const c = ultimo(tablas.c);
  const precio = precioActual || g.cierre;
  const reglas = cfg.reglas;
  const corto = lado === "short";

  let condiciones;
  let sobreextendido;
  let nivelExtremo;
  let relacion;
  const salir = corto ? !(h.cierre < h.ema50 && h.ema20 < h.ema50) && g.cierre > g.ema50 : !(h.cierre > h.ema50 && h.ema20 > h.ema50) && g.cierre < g.ema50;
  if (!corto) {
    const alcistaH = h.cierre > h.ema50 && h.ema20 > h.ema50;
    const alcistaC = c.cierre > c.ema50 && c.ema20 > c.ema50;
    const ruptura = g.cierre > g.max20_previo && g.ratio_volumen >= reglas.volumen_ruptura_minimo;
    const rebote = g.cruce_ema20 && g.ema20 > g.ema50 && g.macd > g.macd_previo && g.ratio_volumen >= 1;
    condiciones = [
      [alcistaC, "Contexto de 4h alcista"], [alcistaH, "Tendencia de 1h alcista"],
      [45 <= h.rsi && h.rsi < 75, "RSI de 1h entre 45 y 75"], [50 <= g.rsi && g.rsi < 75, "RSI de 15m entre 50 y 75"],
      [Boolean(ruptura || rebote), "Ruptura de 20 velas con volumen o recuperación confirmada de EMA20 en 15m"],
    ];
    sobreextendido = precio - h.ema20 > reglas.sobreextension_atr * h.atr;
    const resistencias = [h.max20_previo, h.max55_previo].filter((x) => x > precio);
    nivelExtremo = resistencias.length ? Math.min(...resistencias) : null;
    relacion = nivelExtremo !== null && (nivelExtremo - precio) / (2 * h.atr) < reglas.rr_minimo ? "La resistencia horaria no deja la relación beneficio/riesgo mínima." : null;
  } else {
    const bajistaH = h.cierre < h.ema50 && h.ema20 < h.ema50;
    const bajistaC = c.cierre < c.ema50 && c.ema20 < c.ema50;
    const ruptura = g.cierre < g.min20_previo && g.ratio_volumen >= reglas.volumen_ruptura_minimo;
    const rebote = g.cruce_bajo_ema20 && g.ema20 < g.ema50 && g.macd < g.macd_previo && g.ratio_volumen >= 1;
    condiciones = [
      [bajistaC, "Contexto de 4h bajista"], [bajistaH, "Tendencia de 1h bajista"],
      [25 < h.rsi && h.rsi <= 55, "RSI de 1h entre 25 y 55"], [25 < g.rsi && g.rsi <= 50, "RSI de 15m entre 25 y 50"],
      [Boolean(ruptura || rebote), "Ruptura de mínimos de 20 velas con volumen o rebote rechazado en la EMA20 de 15m"],
    ];
    sobreextendido = h.ema20 - precio > reglas.sobreextension_atr * h.atr;
    const soportes = [h.min20_previo, h.min55_previo].filter((x) => x < precio);
    nivelExtremo = soportes.length ? Math.max(...soportes) : null;
    relacion = nivelExtremo !== null && (precio - nivelExtremo) / (2 * h.atr) < reglas.rr_minimo ? "El soporte horario no deja la relación beneficio/riesgo mínima." : null;
  }

  const motivos = condiciones.filter(([cumple]) => cumple).map(([, texto]) => texto);
  const faltantes = condiciones.filter(([cumple]) => !cumple).map(([, texto]) => texto);
  if (eventosProximos(calendario, ahoraMs, reglas.horas_escudo_macro).length) faltantes.push("Esperar los eventos macro dentro del escudo configurado.");
  if (avisosCalendario(calendario, ahoraMs).length) faltantes.push("Verificar el calendario macro.");
  if (sobreextendido) faltantes.push(corto ? "Precio demasiado alejado por debajo de la EMA20 horaria." : "Precio demasiado alejado de la EMA20 horaria.");
  if (relacion) faltantes.push(relacion);
  const puntaje = puntajeCuenta(condiciones[0][0], condiciones[1][0], condiciones.slice(2).map(([x]) => x));
  if (puntaje < reglas.puntaje_entrada) faltantes.push("El puntaje no alcanza el umbral de entrada.");
  let veredicto;
  if (!faltantes.length) veredicto = "ENTRADA_VALIDA";
  else if (sobreextendido) veredicto = "NO_OPERAR";
  else veredicto = puntaje >= reglas.puntaje_espera ? "ESPERAR_CONFIRMACION" : "VIGILANCIA";

  const lectura = {
    veredicto, puntaje, precio, atr: h.atr, cierre_stop: g.cierre, salir, motivos, faltantes,
    marcos: "4h / 1h / 15m",
    indicadores: corto
      ? { rsi_15m: g.rsi, rsi_1h: h.rsi, volumen_15m: g.ratio_volumen, atr_1h: h.atr }
      : { rsi_15m: g.rsi, rsi_1h: h.rsi, adx_1h: h.adx, volumen_15m: g.ratio_volumen, atr_1h: h.atr },
  };
  if (corto) lectura.soporte = nivelExtremo;
  else lectura.resistencia = nivelExtremo;
  return lectura;
}

export { tablasIntradia };

export function planDeIntradia(lado, lectura, cfg) {
  if (!lectura.atr || lectura.veredicto === "SIN_DATOS") return null;
  return lado === "long" ? planOperativo(lectura.precio, lectura.atr, "intradia", cfg) : planCorto(lectura.precio, lectura.atr, 2.0, cfg, "1h");
}
