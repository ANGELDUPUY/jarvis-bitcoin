// Puntaje de 1 a 10 con cuatro pilares. Port de src/jarvis/puntaje.py.
import { redondear } from "./formato.js";

const PESOS = { tendencia: 0.35, momentum: 0.25, volumen: 0.15, estructura: 0.25 };
const PUNTOS_TENDENCIA = {
  semanal: { ALCISTA: 3, LATERAL: 1.5, SIN_DATOS: 1.5, BAJISTA: 0 },
  diario: { ALCISTA: 4, LATERAL: 1.5, SIN_DATOS: 1.5, BAJISTA: 0 },
  gatillo: { ALCISTA: 2, LATERAL: 1, SIN_DATOS: 1, BAJISTA: 0 },
};

export function pilarTendencia(lecturas) {
  let puntos = 0;
  for (const marco of Object.keys(PUNTOS_TENDENCIA)) puntos += PUNTOS_TENDENCIA[marco][lecturas[marco].tendencia];
  const d = lecturas.diario;
  if (d.adx !== null && d.di_mas !== null && d.di_menos !== null && d.adx >= 20 && d.di_mas > d.di_menos) puntos += 1;
  return Math.min(puntos, 10);
}

export function pilarMomentum(lecturas) {
  const d = lecturas.diario;
  const g = lecturas.gatillo;
  let puntos = 0;
  if (d.rsi !== null) {
    if (d.rsi >= 50 && d.rsi < 70) puntos += 4;
    else if ((d.rsi >= 70 && d.rsi < 80) || (d.rsi >= 45 && d.rsi < 50)) puntos += 2;
    else if (d.rsi >= 30 && d.rsi < 45) puntos += 1;
  }
  if (d.macd_hist !== null && d.macd_hist > 0) puntos += 2;
  if (d.macd_hist !== null && d.macd_hist_previo !== null && d.macd_hist > d.macd_hist_previo) puntos += 1;
  if (g.rsi !== null && g.rsi > 50) puntos += 1.5;
  if (g.macd_hist !== null && g.macd_hist > 0) puntos += 1.5;
  return Math.min(puntos, 10);
}

function puntosVolumen(l) {
  const r = l.ratio_volumen;
  if (r === null) return 5;
  if (l.ultima_vela_alcista) {
    if (r >= 1.5) return 10;
    if (r >= 1.2) return 7.5;
    if (r >= 1.0) return 5.5;
    if (r >= 0.7) return 3.5;
    return 2;
  }
  if (r >= 1.5) return 0;
  if (r >= 1.2) return 2;
  if (r >= 1.0) return 3.5;
  return 5;
}

export const pilarVolumen = (lecturas) => 0.6 * puntosVolumen(lecturas.diario) + 0.4 * puntosVolumen(lecturas.gatillo);

export function pilarEstructura(estructura, rr) {
  let puntos = 0;
  const ext = estructura.extension_atr;
  if (ext === null) puntos += 2;
  else if (ext < -1) puntos += 1;
  else if (ext <= 1) puntos += 4;
  else if (ext <= 2) puntos += 2.5;
  else if (ext <= 3) puntos += 1;
  if (rr === null || rr >= 3) puntos += 4;
  else if (rr >= 2) puntos += 3;
  else if (rr >= 1.5) puntos += 1.5;
  else if (rr >= 1) puntos += 0.5;
  const vol = estructura.ratio_volatilidad;
  if (vol === null) puntos += 1;
  else if (vol <= 1.5) puntos += 2;
  else if (vol <= 2) puntos += 1;
  return Math.min(puntos, 10);
}

export function calcularPuntaje(lecturas, estructura, rr) {
  const tendencia = pilarTendencia(lecturas);
  const momentum = pilarMomentum(lecturas);
  const volumen = pilarVolumen(lecturas);
  const est = pilarEstructura(estructura, rr);
  const total = PESOS.tendencia * tendencia + PESOS.momentum * momentum + PESOS.volumen * volumen + PESOS.estructura * est;
  return {
    total: redondear(Math.min(Math.max(total, 1), 10), 1),
    tendencia: redondear(tendencia, 1),
    momentum: redondear(momentum, 1),
    volumen: redondear(volumen, 1),
    estructura: redondear(est, 1),
  };
}
