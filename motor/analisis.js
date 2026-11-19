// Análisis completo de BTC: swing e intradía, compra y venta. Port de analisis.py y de la parte de lectura de panel.py.
import { calendarioVacio, avisosCalendario, eventosProximos } from "./macro.js";
import { evaluarSwingCorto } from "./corto.js";
import { leerMarco, medirEstructura } from "./lectura.js";
import { evaluarIntradia, planDeIntradia, tablasIntradia } from "./perfiles.js";
import { calcularPuntaje } from "./puntaje.js";
import { planOperativo, planificar } from "./riesgo.js";
import { evaluarEntrada } from "./veredicto.js";

const DIA = 86400000;
const NOTA_USDT = "Cotización en moneda estable; los importes de cartera en USD son aproximados.";
const ESTADO = { ENTRADA_VALIDA: "ENTRADA_VALIDA", ESPERAR_CONFIRMACION: "ESPERANDO_CONFIRMACION" };

/** Mismas comprobaciones que Python: precio válido, precio fresco y velas recientes. */
export function comprobarActualidad(velas, precio, ahoraMs, momentoPrecioMs) {
  if (!Number.isFinite(precio) || precio <= 0) throw new Error("El precio recibido no es válido.");
  const problemas = [];
  const edad = (ahoraMs - momentoPrecioMs) / 1000;
  if (edad > 120 || edad < -60) problemas.push("Precio de cripto desactualizado o con fecha futura: actualizá los datos antes de operar.");
  for (const [marco, duracion] of [["diario", DIA], ["gatillo", 4 * 3600000]]) {
    const t = velas[marco].t;
    if (t.length && ahoraMs - t[t.length - 1] > duracion * 2 + 5 * 60000) problemas.push(`Datos viejos: faltan velas recientes en el marco ${marco}.`);
  }
  return problemas;
}

function avisosDeDatos(velas, lecturas, ahoraMs) {
  const avisos = [NOTA_USDT];
  const t = velas.diario.t;
  if (t.length && ahoraMs - t[t.length - 1] > 2 * DIA + DIA) {
    const f = new Date(t[t.length - 1]);
    const dd = String(f.getUTCDate()).padStart(2, "0");
    const mm = String(f.getUTCMonth() + 1).padStart(2, "0");
    avisos.push(`Datos viejos: la última vela diaria cerrada es del ${dd}/${mm}/${f.getUTCFullYear()}.`);
  }
  if (lecturas.semanal.tendencia === "SIN_DATOS") avisos.push("Poca historia semanal: la tendencia mayor no se pudo medir.");
  if (lecturas.diario.tendencia !== "SIN_DATOS" && lecturas.diario.ema200 === null) avisos.push("Menos de 200 velas diarias: la tendencia se midió con las medias de 20 y 50.");
  return avisos;
}

/** Informe de compra del perfil swing (la ficha principal). */
export function analizarSwingLargo({ velas, precio, ahoraMs, cfg, calendario = calendarioVacio(), riesgoAbiertoPct = 0, momentoPrecioMs = ahoraMs }) {
  const problemasDatos = comprobarActualidad(velas, precio, ahoraMs, momentoPrecioMs);
  if (!velas.diario.c.length) throw new Error("No hay velas diarias cerradas para BTC.");
  const lecturas = {
    semanal: leerMarco("semanal", velas.semanal),
    diario: leerMarco("diario", velas.diario),
    gatillo: leerMarco("gatillo", velas.gatillo),
  };
  const estructura = medirEstructura(velas.diario, precio, lecturas.diario, lecturas.gatillo, cfg.reglas, 365);
  let plan = planificar(precio, lecturas.diario.atr, cfg.cartera, cfg.riesgo, estructura.resistencia);
  const puntaje = calcularPuntaje(lecturas, estructura, plan ? plan.rr : null);
  const eventos = eventosProximos(calendario, ahoraMs, cfg.reglas.horas_escudo_macro);
  let resultado = evaluarEntrada(lecturas, estructura, puntaje, plan, eventos, cfg.reglas, cfg.cartera, "4h", riesgoAbiertoPct);
  const avisosMacro = avisosCalendario(calendario, ahoraMs);
  if (problemasDatos.length) {
    resultado = { veredicto: "NO_OPERAR", motivos: problemasDatos, faltantes: [], nivel_a_vigilar: null };
    plan = null;
  } else if (avisosMacro.length && resultado.veredicto === "ENTRADA_VALIDA") {
    resultado = { veredicto: "ESPERAR_CONFIRMACION", motivos: resultado.motivos, faltantes: ["Actualizar el calendario macro antes de validar una entrada."], nivel_a_vigilar: resultado.nivel_a_vigilar };
  }
  return {
    simbolo: "BTC", clase: "cripto", fuente: "Binance (BTCUSDT)", precio,
    momento_precio: new Date(momentoPrecioMs).toISOString(), demora_min: 0, marco_gatillo: "4h",
    veredicto: resultado.veredicto, estado: ESTADO[resultado.veredicto] || "VIGILANCIA", puntaje, lecturas, estructura, plan,
    motivos: resultado.motivos, faltantes: resultado.faltantes, nivel_a_vigilar: resultado.nivel_a_vigilar,
    eventos_macro: eventos, avisos: [...avisosDeDatos(velas, lecturas, ahoraMs), ...problemasDatos, ...avisosMacro],
    moneda_cotizacion: "USDT",
  };
}

function lecturaSwing(informe) {
  const d = informe.lecturas.diario;
  const g = informe.lecturas.gatillo;
  return {
    veredicto: informe.veredicto, puntaje: informe.puntaje.total, motivos: informe.motivos, faltantes: informe.faltantes,
    resistencia: informe.estructura.resistencia, atr: d.atr,
    indicadores: { rsi_diario: d.rsi, rsi_4h: g.rsi, adx_diario: d.adx, volumen_diario: d.ratio_volumen, atr_diario: d.atr },
  };
}

/**
 * Las cuatro lecturas (swing e intradía, compra y venta) con su plan.
 * `velas` trae solo velas CERRADAS: semanal, diario, gatillo (4h), "1h" y "15m".
 */
export function analizarBTC({ velas, precio, ahoraMs, cfg, calendario = calendarioVacio(), riesgoAbiertoPct = 0, momentoPrecioMs = ahoraMs }) {
  const informe = analizarSwingLargo({ velas, precio, ahoraMs, cfg, calendario, riesgoAbiertoPct, momentoPrecioMs });
  const swingLectura = lecturaSwing(informe);
  const swingCorto = evaluarSwingCorto({ precio, velas }, cfg, ahoraMs, calendario);
  const tablas = tablasIntradia(velas["15m"], velas["1h"], velas.gatillo);
  const largo = evaluarIntradia("long", tablas, cfg, ahoraMs, calendario, precio);
  const corto = evaluarIntradia("short", tablas, cfg, ahoraMs, calendario, precio);
  return {
    informe,
    perfiles: {
      swing: {
        lectura: swingLectura,
        plan: swingLectura.atr ? planOperativo(precio, swingLectura.atr, "swing", cfg) : null,
        corto: swingCorto,
      },
      intradia: {
        lectura: largo,
        plan: largo.atr ? planDeIntradia("long", largo, cfg) : null,
        corto: { lectura: corto, plan: planDeIntradia("short", corto, cfg) },
      },
    },
  };
}
