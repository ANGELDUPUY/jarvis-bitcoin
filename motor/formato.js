// Formato de números al estilo argentino (1.234,50). Igual que src/jarvis/formato.py.

export function numero(valor, decimales = 2) {
  if (valor === null || valor === undefined || Number.isNaN(valor)) return "–";
  const negativo = valor < 0 || Object.is(valor, -0);
  const [entero, decimal] = Math.abs(valor).toFixed(decimales).split(".");
  const miles = entero.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const texto = decimal === undefined ? miles : `${miles},${decimal}`;
  return negativo && Number(texto.replace(/\./g, "").replace(",", ".")) !== 0 ? `-${texto}` : texto;
}

/** Más decimales cuanto más chico es el precio. */
export function precio(valor) {
  if (valor === null || valor === undefined || Number.isNaN(valor)) return "–";
  const absoluto = Math.abs(valor);
  return numero(valor, absoluto >= 1 ? 2 : absoluto >= 0.01 ? 4 : 8);
}

/**
 * Redondeo igual que round() de Python: al decimal más cercano usando el valor binario exacto y,
 * solo si cae justo en el medio (por ejemplo 0,125), al par. toFixed ya usa el valor exacto.
 */
export function redondear(valor, decimales = 0) {
  if (!Number.isFinite(valor)) return valor;
  const largo = valor.toFixed(Math.min(100, decimales + 40));
  const punto = largo.indexOf(".");
  const resto = largo.slice(punto + 1 + decimales);
  if (/^50*$/.test(resto)) {
    // Empate exacto: se elige el vecino par (el truncado hacia cero, o el siguiente si el truncado es impar).
    const factor = 10 ** decimales;
    const truncado = Math.trunc(valor * factor) / factor;
    return Math.round(Math.abs(truncado) * factor) % 2 === 0 ? truncado : truncado + (valor < 0 ? -1 : 1) / factor;
  }
  return Number(valor.toFixed(decimales));
}
