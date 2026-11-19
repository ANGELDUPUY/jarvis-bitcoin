// Lectura de un marco temporal y estructura del gráfico diario. Port de src/jarvis/indicadores.py.
import { adx, atr, bandasBollinger, ema, macd, rsi } from "./indicadores.js";

export const VELAS_MINIMAS = 30;
const VELAS_PENDIENTE = 5;
export const TOLERANCIA_NIVEL = 0.001;

/** Un marco de velas: arreglos paralelos { t, o, h, l, c, v } (t = apertura en milisegundos). */
export const ultimo = (serie, atras = 0) => (serie.length <= atras ? null : serie[serie.length - 1 - atras] ?? null);

function pendientePct(serie) {
  const actual = ultimo(serie);
  const anterior = ultimo(serie, VELAS_PENDIENTE);
  if (actual === null || anterior === null || anterior === 0) return null;
  return (actual / anterior - 1) * 100;
}

export function clasificarTendencia(cierre, ema20, ema50, ema200, pendienteEma50) {
  if (ema50 === null || pendienteEma50 === null) return "SIN_DATOS";
  const [rapida, lenta] = ema200 !== null ? [ema50, ema200] : [ema20, ema50];
  if (rapida === null) return "SIN_DATOS";
  if (cierre > rapida && rapida > lenta && pendienteEma50 > 0) return "ALCISTA";
  if (cierre < rapida && rapida < lenta && pendienteEma50 < 0) return "BAJISTA";
  return "LATERAL";
}

export function leerMarco(marco, velas) {
  const cantidad = velas.c.length;
  if (cantidad < VELAS_MINIMAS) {
    // Con poca historia no se calcula nada; todos los campos quedan en null como en Python.
    return {
      marco, velas: cantidad, cierre: cantidad ? velas.c[cantidad - 1] : 0, tendencia: "SIN_DATOS",
      ema20: null, ema50: null, ema200: null, pendiente_ema20_pct: null, pendiente_ema50_pct: null, adx: null,
      di_mas: null, di_menos: null, rsi: null, macd_hist: null, macd_hist_previo: null, atr: null, atr_pct: null,
      bb_ancho_pct: null, ratio_volumen: null, ultima_vela_alcista: null,
    };
  }
  const { o, h, l, c, v } = velas;
  const ema20 = ema(c, 20);
  const ema50 = ema(c, 50);
  const ema200 = ema(c, 200);
  const atrSerie = atr(h, l, c, 14);
  const bb = bandasBollinger(c, 20, 2);
  const direccional = adx(h, l, c, 14);
  const histograma = macd(c).hist;
  const cierre = c[cantidad - 1];
  const atrActual = ultimo(atrSerie);
  const sup = ultimo(bb.sup);
  const inf = ultimo(bb.inf);
  const medio = ultimo(bb.medio);

  let promedioVolumen = 0;
  if (cantidad >= 21) {
    for (let i = cantidad - 21; i < cantidad - 1; i++) promedioVolumen += v[i];
    promedioVolumen /= 20;
  }
  const pendiente50 = pendientePct(ema50);
  return {
    marco,
    velas: cantidad,
    cierre,
    tendencia: clasificarTendencia(cierre, ultimo(ema20), ultimo(ema50), ultimo(ema200), pendiente50),
    ema20: ultimo(ema20),
    ema50: ultimo(ema50),
    ema200: ultimo(ema200),
    pendiente_ema20_pct: pendientePct(ema20),
    pendiente_ema50_pct: pendiente50,
    adx: ultimo(direccional.adx),
    di_mas: ultimo(direccional.diMas),
    di_menos: ultimo(direccional.diMenos),
    rsi: ultimo(rsi(c, 14)),
    macd_hist: ultimo(histograma),
    macd_hist_previo: ultimo(histograma, 1),
    atr: atrActual,
    atr_pct: atrActual !== null && cierre > 0 ? (atrActual / cierre) * 100 : null,
    bb_ancho_pct: sup !== null && inf !== null && medio ? ((sup - inf) / medio) * 100 : null,
    ratio_volumen: promedioVolumen > 0 ? v[cantidad - 1] / promedioVolumen : null,
    ultima_vela_alcista: cierre >= o[cantidad - 1],
  };
}

export const maximoDe = (serie, ventana, excluirUltima) => {
  const s = excluirUltima ? serie.slice(0, -1) : serie;
  return s.length < 20 ? null : Math.max(...s.slice(-ventana));
};
export const minimoDe = (serie, ventana, excluirUltima) => {
  const s = excluirUltima ? serie.slice(0, -1) : serie;
  return s.length < 20 ? null : Math.min(...s.slice(-ventana));
};

function mediana(valores) {
  const orden = [...valores].sort((a, b) => a - b);
  const m = orden.length >> 1;
  return orden.length % 2 ? orden[m] : (orden[m - 1] + orden[m]) / 2;
}

/** ATR% de hoy frente a su mediana de los últimos 100 días. */
export function ratioVolatilidad(h, l, c) {
  if (c.length < 60) return null;
  const a = atr(h, l, c, 14);
  const pct = a.map((x, i) => (x === null ? null : (x / c[i]) * 100));
  const recientes = pct.slice(-100).filter((x) => x !== null);
  const actual = pct[pct.length - 1];
  if (recientes.length < 30 || actual === null) return null;
  const med = mediana(recientes);
  return med > 0 ? actual / med : null;
}

export function medirEstructura(diario, precio, lecturaDiaria, lecturaGatillo, reglas, periodosAnuales = 252) {
  const { h, l, c } = diario;
  const max20 = maximoDe(h, 20, false);
  const max55 = maximoDe(h, 55, false);
  const max252 = maximoDe(h, 252, false);
  const max20Previo = maximoDe(h, 20, true);
  const max55Previo = maximoDe(h, 55, true);
  const maxAnual = maximoDe(h, periodosAnuales, false);
  const maxAnualPrevio = maximoDe(h, periodosAnuales, true);
  const min20 = l.length >= 20 ? Math.min(...l.slice(-20)) : null;

  const rupturaAlCierre = max20Previo !== null && c[c.length - 1] > max20Previo;
  const volumenOk = lecturaDiaria.ratio_volumen !== null && lecturaDiaria.ratio_volumen >= reglas.volumen_ruptura_minimo;
  const rupturaIntravela = !rupturaAlCierre && max20 !== null && precio > max20;

  const candidatos = [max20Previo, max55Previo, maxAnualPrevio];
  if (!rupturaAlCierre) candidatos.push(max20);
  const porEncima = candidatos.filter((n) => n !== null && n > precio * (1 + TOLERANCIA_NIVEL));
  const resistencia = porEncima.length ? Math.min(...porEncima) : null;

  const { atr: a, ema20, ema50 } = lecturaDiaria;
  const extension = a && ema20 !== null ? (precio - ema20) / a : null;

  let retroceso = false;
  if (lecturaDiaria.tendencia === "ALCISTA" && a && ema20 !== null && ema50 !== null && max20 !== null) {
    const enZona = ema50 <= precio && precio <= ema20 + 0.5 * a;
    const vinoDeArriba = max20 - precio >= a;
    const g = lecturaGatillo;
    const giro = g.ema20 !== null && g.cierre > g.ema20 && g.rsi !== null && g.rsi > 50 &&
      g.macd_hist !== null && g.macd_hist_previo !== null && g.macd_hist > g.macd_hist_previo;
    retroceso = enZona && vinoDeArriba && giro;
  }
  return {
    max20_previo: max20Previo, max20, max55, max252, min20, resistencia,
    ruptura_al_cierre: rupturaAlCierre, ruptura_con_volumen: rupturaAlCierre && volumenOk,
    ruptura_intravela: rupturaIntravela, retroceso_con_giro: retroceso,
    extension_atr: extension, ratio_volatilidad: ratioVolatilidad(h, l, c),
    max_anual: maxAnual, periodos_anuales: periodosAnuales,
  };
}
