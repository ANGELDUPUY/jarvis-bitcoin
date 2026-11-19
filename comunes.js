// Piezas que comparten todas las pantallas: catálogos de estados y plantillas chicas.
import { html } from "./html.js";
import { icono } from "./iconos.js";

export const VEREDICTOS = {
  ENTRADA_VALIDA: { titulo: "Entrada válida", clase: "bien", icono: "check" },
  ESPERAR_CONFIRMACION: { titulo: "Esperar confirmación", clase: "alerta", icono: "reloj" },
  VIGILANCIA: { titulo: "Vigilancia", clase: "neutro", icono: "ojo" },
  NO_OPERAR: { titulo: "No operar", clase: "critico", icono: "cruz" },
  SIN_DATOS: { titulo: "Sin datos", clase: "neutro", icono: "plano" },
};

export const ACCIONES = {
  MANTENER: { titulo: "Mantener", clase: "bien", icono: "check" },
  SUBIR_STOP: { titulo: "Subir el stop", clase: "acento", icono: "arriba" },
  REDUCIR: { titulo: "Reducir", clase: "serio", icono: "plano" },
  SALIR: { titulo: "Salir", clase: "critico", icono: "salir" },
};

export const TENDENCIAS = {
  ALCISTA: { titulo: "alcista", clase: "sube", icono: "arriba" },
  BAJISTA: { titulo: "bajista", clase: "baja", icono: "abajo" },
  LATERAL: { titulo: "lateral", clase: "", icono: "plano" },
  SIN_DATOS: { titulo: "sin datos", clase: "", icono: "plano" },
};

export const nombrePerfil = (perfil) => (perfil === "intradia" ? "intradía" : "swing");

export function chip(definicion, grande = false) {
  return html`<span class="chip ${definicion.clase}${grande ? " grande" : ""}"
    ><span class="punto">${icono(definicion.icono)}</span>${definicion.titulo}</span
  >`;
}

export function tendencia(etiqueta, valor) {
  const t = TENDENCIAS[valor] || TENDENCIAS.SIN_DATOS;
  return html`<span class="tend ${t.clase}">${icono(t.icono)}<span>${etiqueta} ${t.titulo}</span></span>`;
}

export function lista(titulo, clase, lineas) {
  if (!lineas || !lineas.length) return "";
  return html`<h3>${titulo}</h3>
    <ul class="puntos ${clase}">
      ${lineas.map((linea) => html`<li><span>${linea}</span></li>`)}
    </ul>`;
}
