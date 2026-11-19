// Plantillas HTML con escape automático: todo valor intercalado se escapa,
// salvo que venga de otra plantilla o de seguro().

class Seguro {
  constructor(texto) {
    this.texto = texto;
  }
  toString() {
    return this.texto;
  }
}

const REEMPLAZOS = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

export function escapar(texto) {
  return String(texto).replace(/[&<>"']/g, (c) => REEMPLAZOS[c]);
}

function incrustar(valor) {
  if (valor === null || valor === undefined || valor === false) return "";
  if (valor instanceof Seguro) return valor.texto;
  if (Array.isArray(valor)) return valor.map(incrustar).join("");
  return escapar(valor);
}

export function html(partes, ...valores) {
  let salida = partes[0];
  valores.forEach((valor, i) => {
    salida += incrustar(valor) + partes[i + 1];
  });
  return new Seguro(salida);
}

/** Marca como seguro un texto escrito en el código (nunca datos externos). */
export function seguro(texto) {
  return new Seguro(texto);
}

export function pintar(elemento, plantilla) {
  elemento.innerHTML = plantilla instanceof Seguro ? plantilla.texto : escapar(plantilla);
}
