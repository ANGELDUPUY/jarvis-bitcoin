// Alertas escalonadas del puntaje 6 al 10 y seguimiento de cada trade. Port de src/jarvis/alertas.py.
// Es una función pura: recibe el estado guardado y las lecturas, y devuelve el estado nuevo y los avisos a mostrar.
// El puntaje son reglas técnicas, no una probabilidad de ganar; cada aviso lo aclara.
import { numero, precio as fmt } from "../motor/formato.js";

export const NIVEL_MIN = 6;
export const NIVEL_MAX = 10;
export const PRIORIDAD = { 6: 3, 7: 3, 8: 4, 9: 5, 10: 5 }; // 3 normal, 4 alta, 5 máxima
const PERFILES = { swing: "swing", intradia: "intradía" };
const LADOS = { long: ["LONG", "chart_with_upwards_trend", "green_circle"], short: ["SHORT", "chart_with_downwards_trend", "red_circle"] };
const VEREDICTOS = { ENTRADA_VALIDA: "Entrada válida", ESPERAR_CONFIRMACION: "Esperar confirmación", VIGILANCIA: "Vigilancia" };
const LECTURA_NO_PROB = "Puntaje de reglas técnicas, no una probabilidad de ganar.";
const RECORDATORIOS_SALIDA_S = 300;
const MAX_RECORDATORIOS_SALIDA = 12;
const HISTORIAL = 20;

export const ALERTAS_DEFECTO = Object.freeze({
  umbral: 6, histeresis: 0.3,
  recordatorios_min: [0, 0, 60, 30, 15], // niveles 6, 7, 8, 9 y 10
  maximo_recordatorios: 6, persistencia_min: 10, enfriamiento_intradia_min: 90, enfriamiento_swing_min: 480, maximo_diario: 30,
  avisar_fin: false,
});

export const estadoInicial = () => ({ claves: {}, diario: { dia: "", n: 0 }, historial: [], fallas: 0, sin_datos_avisado: false });

export function nivelDe(puntaje, veredicto, umbral) {
  if (puntaje === null || puntaje === undefined || !veredicto || veredicto === "NO_OPERAR" || veredicto === "SIN_DATOS") return 0;
  if (puntaje < umbral) return 0;
  return Math.min(NIVEL_MAX, Math.max(NIVEL_MIN, Math.floor(puntaje + 1e-9)));
}

function mensajeSenal(perfil, lado, nivel, lectura, plan, motivo) {
  const titulo = `BTC ${LADOS[lado][0]} · ${nivel}/10 · ${PERFILES[perfil]}`;
  const lineas = [`${motivo}${VEREDICTOS[lectura.veredicto] || lectura.veredicto}. Puntaje ${numero(lectura.puntaje, 1)} de 10.`, `Precio ${fmt(lectura.precio)} USDT.`];
  if (plan) lineas.push(`Plan: stop ${fmt(plan.stop)} · objetivo ${fmt(plan.objetivo_2)}.`);
  if (lectura.veredicto !== "ENTRADA_VALIDA" && lectura.faltantes?.length) lineas.push(`Falta: ${lectura.faltantes[0]}`);
  else if (lectura.veredicto === "ENTRADA_VALIDA") lineas.push("Se cumplen todas las condiciones.");
  if (lado === "short") lineas.push("Short: requiere futuros o margen.");
  lineas.push(LECTURA_NO_PROB);
  return [titulo, lineas.join("\n")];
}

class Ciclo {
  constructor(estado, cfg, ahoraMs) {
    this.estado = structuredClone(estado);
    this.cfg = cfg;
    this.ahora = ahoraMs / 1000;
    this.avisos = [];
    this.senales = [];
  }

  enviar(titulo, mensaje, prioridad, etiquetas, nivel = 0, cuenta = false) {
    this.avisos.push({ titulo, mensaje, prioridad, etiquetas, nivel });
    this.estado.historial.unshift({ momento: new Date(this.ahora * 1000).toISOString(), titulo, nivel, prioridad, enviado: true });
    this.estado.historial.length = Math.min(this.estado.historial.length, HISTORIAL);
    if (cuenta) this.estado.diario.n += 1;
  }

  cupoDiario() {
    const dia = new Date(this.ahora * 1000).toISOString().slice(0, 10);
    if (this.estado.diario.dia !== dia) this.estado.diario = { dia, n: 0 };
    return this.estado.diario.n < this.cfg.maximo_diario;
  }

  senal(perfil, lado, lectura, plan) {
    const clave = `senal:${perfil}:${lado}`;
    const previo = { obs: 0, max: 0, ultimo: 0, recordatorios: 0, cand: null, ...(this.estado.claves[clave] || {}) };
    const { puntaje, veredicto } = lectura;
    const umbral = this.cfg.umbral;
    let obs = nivelDe(puntaje, veredicto, umbral);
    // Histéresis: un puntaje que oscila justo bajo un nivel no lo hace subir y bajar a cada ciclo.
    if (obs < previo.obs && nivelDe(puntaje === null || puntaje === undefined ? null : puntaje + this.cfg.histeresis, veredicto, umbral) >= previo.obs) obs = previo.obs;
    previo.obs = obs;
    this.senales.push({ perfil, lado, nivel: obs, puntaje, veredicto });
    const etiquetas = [LADOS[lado][1], LADOS[lado][2]];

    if (obs === 0) {
      if (previo.max && this.cfg.avisar_fin) {
        this.enviar(`BTC ${LADOS[lado][0]} · señal terminada · ${PERFILES[perfil]}`, `Ya no hay señal. ${LECTURA_NO_PROB}`, 2, etiquetas, 0, true);
      }
      Object.assign(previo, { max: 0, recordatorios: 0, cand: null });
    } else if (obs > previo.max) {
      previo.cand = previo.cand ?? this.ahora;
      const sostenida = this.ahora - previo.cand >= this.cfg.persistencia_min * 60;
      const enfriamiento = (perfil === "intradia" ? this.cfg.enfriamiento_intradia_min : this.cfg.enfriamiento_swing_min) * 60;
      const enEnfriamiento = previo.max === 0 && obs < 9 && this.ahora - previo.ultimo < enfriamiento;
      if (sostenida && !enEnfriamiento && this.cupoDiario()) {
        const [titulo, mensaje] = mensajeSenal(perfil, lado, obs, lectura, plan, previo.max ? "Sube: " : "");
        this.enviar(titulo, mensaje, PRIORIDAD[obs], etiquetas, obs, true);
        Object.assign(previo, { max: obs, ultimo: this.ahora, recordatorios: 0, cand: null });
      }
    } else {
      previo.cand = null;
      const minutos = this.cfg.recordatorios_min[obs - NIVEL_MIN];
      if (minutos && previo.recordatorios < this.cfg.maximo_recordatorios && this.ahora - previo.ultimo >= minutos * 60 && this.cupoDiario()) {
        const [titulo, mensaje] = mensajeSenal(perfil, lado, obs, lectura, plan, "Recordatorio · ");
        this.enviar(titulo, mensaje, PRIORIDAD[obs], etiquetas, obs, true);
        previo.ultimo = this.ahora;
        previo.recordatorios += 1;
      }
    }
    this.estado.claves[clave] = previo;
  }

  operaciones(abiertas) {
    const activas = new Set();
    for (const op of abiertas) {
      const seg = op.seguimiento;
      if (!seg || !seg.accion) continue;
      activas.add(String(op.id));
      const base = `op:${op.id}`;
      const perfil = PERFILES[op.perfil] || op.perfil || "swing";
      const titulo = `BTC · operación ${op.modo} · ${perfil}`;
      const resumen = `Precio ${fmt(seg.precio)} · entrada ${fmt(op.entrada)} · ${numero(seg.ganancia_r, 2)} veces el riesgo.`;
      const motivos = (seg.motivos || []).slice(0, 2).join(" ");
      const e = (this.estado.claves[base] ??= { accion: "", ultimo: 0, n: 0, stop_aviso: 0, hito: 0 });
      if (seg.accion === "SALIR") {
        if (e.accion !== "SALIR" || (e.n < MAX_RECORDATORIOS_SALIDA && this.ahora - e.ultimo >= RECORDATORIOS_SALIDA_S)) {
          this.enviar(`SALIR · ${titulo}`, `${motivos}\n${resumen}\nLa venta se hace en tu exchange: Jarvis no opera por vos.`, 5, ["rotating_light"], 10);
          Object.assign(e, { n: e.accion === "SALIR" ? e.n + 1 : 1, accion: "SALIR", ultimo: this.ahora });
        }
      } else if (seg.accion === "REDUCIR") {
        if (e.accion !== "REDUCIR") {
          this.enviar(`REDUCIR · ${titulo}`, `${motivos}\n${resumen}`, 4, ["warning"], 8);
          Object.assign(e, { accion: "REDUCIR", ultimo: this.ahora, n: 0 });
        }
      } else {
        if (e.accion === "SALIR" || e.accion === "REDUCIR") e.n = 0;
        e.accion = seg.accion;
        if (seg.stop_sugerido && Math.abs(seg.stop_sugerido - e.stop_aviso) > 1e-9) {
          this.enviar(`Subir el stop · ${titulo}`, `Subí el stop de ${fmt(op.stop_actual)} a ${fmt(seg.stop_sugerido)} y movelo también en tu exchange.\n${resumen}`, 3, ["arrow_up"], 6);
          e.stop_aviso = seg.stop_sugerido;
        }
      }
      for (const hito of [1, 2, 3]) {
        if (seg.ganancia_r >= hito && hito > e.hito) {
          this.enviar(`+${hito}R · ${titulo}`, `La operación llegó a +${hito} veces el riesgo inicial.\n${resumen}`, 3, ["moneybag"], 6);
          e.hito = hito;
        }
      }
    }
    for (const clave of Object.keys(this.estado.claves)) {
      if (clave.startsWith("op:") && !activas.has(clave.slice(3))) delete this.estado.claves[clave];
    }
  }
}

/**
 * Un ciclo de vigilancia con lecturas válidas.
 * entrada: { senales: [{ perfil, lado, lectura, plan }], operaciones: [{ id, modo, perfil, entrada, stop_actual, seguimiento }] }
 */
export function procesarCiclo(estado, entrada, cfg, ahoraMs) {
  const c = new Ciclo(estado, { ...ALERTAS_DEFECTO, ...cfg }, ahoraMs);
  for (const s of entrada.senales) c.senal(s.perfil, s.lado, s.lectura, s.plan);
  c.operaciones(entrada.operaciones || []);
  if (c.estado.sin_datos_avisado) c.enviar("Jarvis volvió a leer el mercado", "Se recuperó la lectura de datos.", 2, ["white_check_mark"]);
  c.estado.fallas = 0;
  c.estado.sin_datos_avisado = false;
  return { estado: c.estado, avisos: c.avisos, senales: c.senales };
}

/**
 * Si la app estuvo cerrada o en segundo plano, no se vio qué pasó en el medio: una señal candidata
 * tiene que volver a sostenerse con la app abierta antes de avisar.
 */
export function olvidarCandidatas(estado) {
  const nuevo = structuredClone(estado);
  for (const [clave, valor] of Object.entries(nuevo.claves)) if (clave.startsWith("senal:")) valor.cand = null;
  return nuevo;
}

const FALLAS_PARA_AVISAR = 5;

/** Un ciclo en el que no se pudieron leer los datos: avisa una sola vez tras varias fallas seguidas. */
export function procesarFalla(estado, mensaje, ahoraMs) {
  const c = new Ciclo(estado, ALERTAS_DEFECTO, ahoraMs);
  c.estado.fallas += 1;
  if (c.estado.fallas >= FALLAS_PARA_AVISAR && !c.estado.sin_datos_avisado) {
    c.enviar("Jarvis no puede leer el mercado", `Sin datos hace ${c.estado.fallas} intentos: no hay alertas hasta que se recupere. ${mensaje}`, 4, ["warning"]);
    c.estado.sin_datos_avisado = true;
  }
  return { estado: c.estado, avisos: c.avisos, senales: [] };
}
