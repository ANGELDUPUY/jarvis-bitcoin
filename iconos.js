// Iconos de línea, dibujados en una grilla de 16 x 16.
import { seguro } from "./html.js";

const TRAZOS = {
  check: '<path d="M3.5 8.5l3 3 6-7"/>',
  cruz: '<path d="M4 4l8 8M12 4l-8 8"/>',
  reloj: '<circle cx="8" cy="8" r="5.5"/><path d="M8 5v3l2 1.5"/>',
  ojo: '<path d="M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8s-2.5 4.5-6.5 4.5S1.5 8 1.5 8z"/><circle cx="8" cy="8" r="1.8"/>',
  arriba: '<path d="M8 13V3M3.5 7.5L8 3l4.5 4.5"/>',
  abajo: '<path d="M8 3v10M3.5 8.5L8 13l4.5-4.5"/>',
  plano: '<path d="M3 8h10"/>',
  salir: '<path d="M6 2.5H3.5v11H6M10 5l3 3-3 3M13 8H6.5"/>',
  volver: '<path d="M13 8H3M7.5 3.5L3 8l4.5 4.5"/>',
  papelera: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/>',
  actualizar: '<path d="M13 8a5 5 0 1 1-1.5-3.5M13 3v2.5h-2.5"/>',
};

export function icono(nombre) {
  return seguro(
    `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" ` +
      `stroke-linejoin="round" aria-hidden="true">${TRAZOS[nombre] || ""}</svg>`
  );
}
