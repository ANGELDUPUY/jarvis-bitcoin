// Indicadores técnicos, equivalentes a TA-Lib (suavizado de Wilder y semillas por promedio simple).
// Cada función recibe arreglos de números y devuelve un arreglo del mismo largo con null donde
// todavía no hay historia suficiente. Se comprueban contra Python en tests/js/indicadores.test.mjs.

const vacio = (n) => new Array(n).fill(null);

export function sma(valores, periodo) {
  const salida = vacio(valores.length);
  let suma = 0;
  for (let i = 0; i < valores.length; i++) {
    suma += valores[i];
    if (i >= periodo) suma -= valores[i - periodo];
    if (i >= periodo - 1) salida[i] = suma / periodo;
  }
  return salida;
}

/** EMA con semilla = promedio de las primeras `periodo` velas (como TA-Lib). `desde` es el índice del primer dato válido. */
export function ema(valores, periodo, desde = 0) {
  const salida = vacio(valores.length);
  const inicio = desde + periodo - 1;
  if (valores.length <= inicio) return salida;
  let suma = 0;
  for (let i = desde; i <= inicio; i++) suma += valores[i];
  let previo = suma / periodo;
  salida[inicio] = previo;
  const k = 2 / (periodo + 1);
  for (let i = inicio + 1; i < valores.length; i++) {
    previo = (valores[i] - previo) * k + previo;
    salida[i] = previo;
  }
  return salida;
}

export function rsi(cierres, periodo = 14) {
  const n = cierres.length;
  const salida = vacio(n);
  if (n <= periodo) return salida;
  let subas = 0;
  let bajas = 0;
  for (let i = 1; i <= periodo; i++) {
    const d = cierres[i] - cierres[i - 1];
    if (d > 0) subas += d;
    else bajas -= d;
  }
  let promSube = subas / periodo;
  let promBaja = bajas / periodo;
  const valor = () => (promSube + promBaja === 0 ? 0 : (100 * promSube) / (promSube + promBaja));
  salida[periodo] = valor();
  for (let i = periodo + 1; i < n; i++) {
    const d = cierres[i] - cierres[i - 1];
    promSube = (promSube * (periodo - 1) + (d > 0 ? d : 0)) / periodo;
    promBaja = (promBaja * (periodo - 1) + (d < 0 ? -d : 0)) / periodo;
    salida[i] = valor();
  }
  return salida;
}

function rangoVerdadero(h, l, c, i) {
  return Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1]));
}

export function atr(h, l, c, periodo = 14) {
  const n = c.length;
  const salida = vacio(n);
  if (n <= periodo) return salida;
  let suma = 0;
  for (let i = 1; i <= periodo; i++) suma += rangoVerdadero(h, l, c, i);
  let previo = suma / periodo;
  salida[periodo] = previo;
  for (let i = periodo + 1; i < n; i++) {
    previo = (previo * (periodo - 1) + rangoVerdadero(h, l, c, i)) / periodo;
    salida[i] = previo;
  }
  return salida;
}

/** ADX y los indicadores direccionales +DI y -DI (suavizado de Wilder, igual que TA-Lib). */
export function adx(h, l, c, periodo = 14) {
  const n = c.length;
  const dx = vacio(n);
  const diMas = vacio(n);
  const diMenos = vacio(n);
  const adxSalida = vacio(n);
  if (n <= periodo * 2) return { adx: adxSalida, diMas, diMenos };
  const dmMas = (i) => {
    const sube = h[i] - h[i - 1];
    const baja = l[i - 1] - l[i];
    return sube > baja && sube > 0 ? sube : 0;
  };
  const dmMenos = (i) => {
    const sube = h[i] - h[i - 1];
    const baja = l[i - 1] - l[i];
    return baja > sube && baja > 0 ? baja : 0;
  };
  // Las primeras (periodo - 1) velas se suman; la siguiente ya aplica el suavizado.
  let sMas = 0;
  let sMenos = 0;
  let sTr = 0;
  for (let i = 1; i < periodo; i++) {
    sMas += dmMas(i);
    sMenos += dmMenos(i);
    sTr += rangoVerdadero(h, l, c, i);
  }
  for (let i = periodo; i < n; i++) {
    sMas = sMas - sMas / periodo + dmMas(i);
    sMenos = sMenos - sMenos / periodo + dmMenos(i);
    sTr = sTr - sTr / periodo + rangoVerdadero(h, l, c, i);
    const dim = sTr === 0 ? 0 : (100 * sMas) / sTr;
    const din = sTr === 0 ? 0 : (100 * sMenos) / sTr;
    diMas[i] = dim;
    diMenos[i] = din;
    dx[i] = dim + din === 0 ? 0 : (100 * Math.abs(dim - din)) / (dim + din);
  }
  let suma = 0;
  for (let i = periodo; i < periodo * 2; i++) suma += dx[i];
  let previo = suma / periodo;
  adxSalida[periodo * 2 - 1] = previo;
  for (let i = periodo * 2; i < n; i++) {
    previo = (previo * (periodo - 1) + dx[i]) / periodo;
    adxSalida[i] = previo;
  }
  return { adx: adxSalida, diMas, diMenos };
}

/** MACD (12, 26, 9) como TA-Lib: la EMA rápida arranca en el mismo punto que la lenta. */
export function macd(cierres, rapida = 12, lenta = 26, senal = 9) {
  const n = cierres.length;
  const lineaSalida = vacio(n);
  const senalSalida = vacio(n);
  const histSalida = vacio(n);
  if (n < lenta + senal - 1) return { macd: lineaSalida, senal: senalSalida, hist: histSalida };
  const emaLenta = ema(cierres, lenta);
  const emaRapida = ema(cierres, rapida, lenta - rapida);
  const linea = vacio(n);
  for (let i = lenta - 1; i < n; i++) linea[i] = emaRapida[i] - emaLenta[i];
  const emaSenal = ema(linea.map((v) => (v === null ? 0 : v)), senal, lenta - 1);
  // TA-Lib publica la línea, la señal y el histograma juntos, desde que la señal existe.
  for (let i = lenta + senal - 2; i < n; i++) {
    lineaSalida[i] = linea[i];
    senalSalida[i] = emaSenal[i];
    histSalida[i] = lineaSalida[i] - emaSenal[i];
  }
  return { macd: lineaSalida, senal: senalSalida, hist: histSalida };
}

export function bandasBollinger(cierres, periodo = 20, desvios = 2) {
  const medio = sma(cierres, periodo);
  const sup = vacio(cierres.length);
  const inf = vacio(cierres.length);
  for (let i = periodo - 1; i < cierres.length; i++) {
    let suma = 0;
    for (let j = i - periodo + 1; j <= i; j++) suma += (cierres[j] - medio[i]) ** 2;
    const desvio = Math.sqrt(suma / periodo); // poblacional, como TA-Lib
    sup[i] = medio[i] + desvios * desvio;
    inf[i] = medio[i] - desvios * desvio;
  }
  return { sup, medio, inf };
}
