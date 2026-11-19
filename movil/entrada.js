// Lectura de lo que escribe la persona en los formularios.

/**
 * Convierte "68.000,50", "68000.5", "68,5" o "68 000" en número. Devuelve NaN si no se entiende.
 * Un punto solo se toma como separador de miles cuando hay grupos de exactamente tres cifras ("68.000").
 */
export function leerNumero(texto) {
  if (typeof texto === "number") return texto;
  let t = String(texto ?? "").trim().replace(/[\s $]/g, "");
  if (!t || !/^[-+]?[\d.,]+$/.test(t)) return NaN;
  const punto = t.lastIndexOf(".");
  const coma = t.lastIndexOf(",");
  if (punto >= 0 && coma >= 0) {
    // El último separador es el decimal; el otro agrupa miles.
    t = coma > punto ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  } else if (coma >= 0) {
    t = t.split(",").length > 2 ? t.replace(/,/g, "") : t.replace(",", ".");
  } else if (punto >= 0 && /^[-+]?[1-9]\d{0,2}(\.\d{3})+$/.test(t)) { // "0.125" empieza en cero: es decimal
    t = t.replace(/\./g, "");
  }
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}
