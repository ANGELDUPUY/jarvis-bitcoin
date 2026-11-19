// Seguimiento de cada operación abierta del diario: mantener, subir el stop, reducir o salir.
// Swing: reglas del gráfico diario (veredicto.evaluarPosicion). Intradía: cierres de 15m y ATR horario (port de panel.seguir_intradia).
import { precio as fmt } from "../motor/formato.js";
import { evaluarIntradia, tablasIntradia } from "../motor/perfiles.js";
import { evaluarPosicion } from "../motor/veredicto.js";

const VELA_15M = 15 * 60000;
const DIA = 86400000;

/** Mayor cierre diario desde la entrada (base del stop dinámico); un cierre anterior a la compra no cuenta. */
export function maximoCierreDesde(diario, fechaEntradaMs) {
  let maximo = null;
  for (let i = 0; i < diario.t.length; i++) {
    if (diario.t[i] + DIA > fechaEntradaMs && (maximo === null || diario.c[i] > maximo)) maximo = diario.c[i];
  }
  return maximo;
}

function seguirSwing(op, analisis, velas, cfg) {
  const informe = analisis.informe;
  const posicion = {
    entrada: op.entrada, stop_inicial: op.stop_inicial, stop_actual: op.stop_actual,
    maximo_desde_entrada: maximoCierreDesde(velas.diario, op.fecha_entrada),
  };
  const r = evaluarPosicion(posicion, informe.precio, informe.lecturas.diario, informe.puntaje, cfg.riesgo);
  return { ...r, precio: informe.precio, resultado_usd: (informe.precio - op.entrada) * op.unidades, avisos: [] };
}

function seguirIntradia(op, analisis, velas, cfg, calendario, ahoraMs) {
  const precio = analisis.informe.precio;
  const tablas = tablasIntradia(velas["15m"], velas["1h"], velas.gatillo);
  const lectura = evaluarIntradia("long", tablas, cfg, ahoraMs, calendario, precio);
  const entrada = op.entrada;
  const distancia = entrada - op.stop_inicial;
  const objetivo = entrada + 2 * distancia;
  const estado = op.stop_actual >= entrada ? "PROTECCION_TRAILING" : "POSICION_ACTIVA";
  let accion = "MANTENER";
  let sugerido = null;
  let motivos = ["Seguimiento intradía: cierres de 15m, contexto de 1h y stop por ATR horario."];
  if (precio <= op.stop_actual) {
    accion = "SALIR"; motivos = ["El precio tocó el stop vigente."];
  } else if (precio >= objetivo) {
    accion = "SALIR"; motivos = ["El precio alcanzó el objetivo intradía de 2R brutos."];
  } else if (lectura.salir) {
    accion = "SALIR"; motivos = ["Se perdió la tendencia horaria y el cierre de 15m quedó bajo su EMA50."];
  } else if (lectura.atr) {
    const v15 = velas["15m"];
    let maximo = entrada;
    for (let i = 0; i < v15.t.length; i++) if (v15.t[i] + VELA_15M > op.fecha_entrada && v15.c[i] > maximo) maximo = v15.c[i];
    if (maximo >= entrada + distancia) {
      const candidato = Math.max(entrada, maximo - 2 * lectura.atr);
      if (candidato >= precio) {
        accion = "SALIR"; motivos = ["El precio ya quedó debajo de la protección intradía calculada."];
      } else if (candidato > op.stop_actual) {
        accion = "SUBIR_STOP"; sugerido = candidato;
        motivos = ["La operación superó 1R al cierre: se puede subir el stop con 2 ATR horarios."];
      }
    }
  }
  return { accion, estado, stop_sugerido: sugerido, ganancia_r: (precio - entrada) / distancia, motivos, precio, resultado_usd: (precio - entrada) * op.unidades, avisos: [] };
}

/** Seguimiento de una operación abierta. Devuelve null si faltan datos (nunca inventa una acción). */
export function seguirOperacion(op, analisis, velas, cfg, calendario, ahoraMs) {
  try {
    return op.perfil === "intradia" ? seguirIntradia(op, analisis, velas, cfg, calendario, ahoraMs) : seguirSwing(op, analisis, velas, cfg);
  } catch (error) {
    return { accion: null, error: error.message, motivos: [`No se pudo evaluar la operación: ${error.message}`], precio: analisis.informe.precio, ganancia_r: null, resultado_usd: null, avisos: [] };
  }
}

export const etiquetaAccion = { MANTENER: "Mantener", SUBIR_STOP: "Subir el stop", REDUCIR: "Reducir", SALIR: "Salir" };
export { fmt };
