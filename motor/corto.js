// Lectura de venta (short): espejo de las reglas de compra. Port de src/jarvis/corto.py.
import { numero, precio as fmt } from "./formato.js";
import { leerMarco, minimoDe, ratioVolatilidad } from "./lectura.js";
import { avisosCalendario, eventosProximos } from "./macro.js";
import { calcularPuntaje } from "./puntaje.js";
import { planCorto } from "./riesgo.js";

const RSI_SOBREVENTA_EXTREMA = 20;
const INVERSA = { ALCISTA: "BAJISTA", BAJISTA: "ALCISTA", LATERAL: "LATERAL", SIN_DATOS: "SIN_DATOS" };
const neg = (v) => (v === null ? null : -v);

/** La misma lectura vista desde el lado vendedor. */
export function espejo(l) {
  return {
    ...l,
    tendencia: INVERSA[l.tendencia],
    rsi: l.rsi === null ? null : 100 - l.rsi,
    macd_hist: neg(l.macd_hist),
    macd_hist_previo: neg(l.macd_hist_previo),
    di_mas: l.di_menos,
    di_menos: l.di_mas,
    ultima_vela_alcista: l.ultima_vela_alcista === null ? null : !l.ultima_vela_alcista,
  };
}

export function medirEstructuraCorta(diario, precio, d, g, reglas, periodosAnuales = 365) {
  const { h, l, c } = diario;
  const min20 = minimoDe(l, 20, false);
  const min20Previo = minimoDe(l, 20, true);
  const min55Previo = minimoDe(l, 55, true);
  const minAnualPrevio = minimoDe(l, periodosAnuales, true);
  const ruptura = min20Previo !== null && c[c.length - 1] < min20Previo;
  const volumenOk = d.ratio_volumen !== null && d.ratio_volumen >= reglas.volumen_ruptura_minimo;

  const candidatos = [min20Previo, min55Previo, minAnualPrevio];
  if (!ruptura) candidatos.push(min20);
  const porDebajo = candidatos.filter((n) => n !== null && n < precio * (1 - 0.001));
  const soporte = porDebajo.length ? Math.max(...porDebajo) : null;

  const extension = d.atr && d.ema20 !== null ? (d.ema20 - precio) / d.atr : null;
  let retroceso = false;
  if (d.tendencia === "BAJISTA" && d.atr && d.ema20 !== null && d.ema50 !== null && min20 !== null) {
    const enZona = d.ema20 - 0.5 * d.atr <= precio && precio <= d.ema50;
    const vinoDeAbajo = precio - min20 >= d.atr;
    const giro = g.ema20 !== null && g.cierre < g.ema20 && g.rsi !== null && g.rsi < 50 &&
      g.macd_hist !== null && g.macd_hist_previo !== null && g.macd_hist < g.macd_hist_previo;
    retroceso = enZona && vinoDeAbajo && giro;
  }
  return {
    min20_previo: min20Previo, min20, soporte, ruptura_al_cierre: ruptura, ruptura_con_volumen: ruptura && volumenOk,
    retroceso_con_giro: retroceso, extension_atr: extension, ratio_volatilidad: ratioVolatilidad(h, l, c),
  };
}

const sinDatos = (texto, precio) => ({ veredicto: "SIN_DATOS", puntaje: null, atr: null, precio, motivos: [], faltantes: [texto] });

/** Perfil swing (semanal / diario / 4h) para ventas. Devuelve { lectura, plan }. */
export function evaluarSwingCorto(datos, cfg, ahoraMs, calendario) {
  const { precio } = datos;
  if (datos.velas.diario.c.length < 55 || datos.velas.gatillo.c.length < 55) {
    return { lectura: sinDatos("Falta historia para el perfil swing.", precio), plan: null };
  }
  const lecturas = {
    semanal: leerMarco("semanal", datos.velas.semanal),
    diario: leerMarco("diario", datos.velas.diario),
    gatillo: leerMarco("gatillo", datos.velas.gatillo),
  };
  const { semanal: s, diario: d, gatillo: g } = lecturas;
  if (d.atr === null || d.tendencia === "SIN_DATOS") return { lectura: sinDatos("Faltan indicadores diarios.", precio), plan: null };

  const reglas = cfg.reglas;
  const est = medirEstructuraCorta(datos.velas.diario, precio, d, g, reglas, 365);
  const multiplicador = cfg.riesgo.multiplicador_atr_cripto;
  const distancia = multiplicador * d.atr;
  const rr = est.soporte !== null ? (precio - est.soporte) / distancia : null;
  const puntaje = calcularPuntaje({ semanal: espejo(s), diario: espejo(d), gatillo: espejo(g) }, est, rr);
  const plan = planCorto(precio, d.atr, multiplicador, cfg, "diario");

  const lectura = {
    puntaje: puntaje.total,
    pilares: { tendencia: puntaje.tendencia, momentum: puntaje.momentum, volumen: puntaje.volumen, estructura: puntaje.estructura },
    atr: d.atr, precio, soporte: est.soporte, cierre_stop: d.cierre, salir: d.tendencia === "ALCISTA",
    marcos: "Semanal / diario / 4h",
    indicadores: { rsi_diario: d.rsi, rsi_4h: g.rsi, volumen_diario: d.ratio_volumen },
  };

  const bloqueos = [];
  if (d.tendencia === "ALCISTA" && s.tendencia === "ALCISTA") bloqueos.push("Tendencia alcista en el semanal y en el diario: la estructura va en contra de una venta.");
  if (est.ratio_volatilidad !== null && est.ratio_volatilidad > reglas.volatilidad_extrema) bloqueos.push(`Volatilidad extrema: el rango diario es ${numero(est.ratio_volatilidad, 1)} veces el habitual.`);
  if (est.extension_atr !== null && est.extension_atr > reglas.sobreextension_atr) bloqueos.push(`Precio sobreextendido a la baja: está ${numero(est.extension_atr, 1)} ATR por debajo de su media de 20 días.`);
  if (d.rsi !== null && d.rsi <= RSI_SOBREVENTA_EXTREMA) bloqueos.push(`Sobreventa extrema: RSI diario en ${numero(d.rsi, 0)}.`);
  if (plan === null || plan.unidades <= 0) bloqueos.push("Con el capital y los límites configurados no alcanza para una unidad.");
  if (bloqueos.length) return { lectura: { ...lectura, veredicto: "NO_OPERAR", motivos: bloqueos, faltantes: [] }, plan };

  const motivos = [];
  const faltantes = [];
  let nivelVigilar = null;

  if (d.tendencia === "BAJISTA") motivos.push("El gráfico diario está en tendencia bajista.");
  else if (d.tendencia === "ALCISTA") {
    faltantes.push("El diario sigue alcista: falta que pierda la media de 50 días.");
    nivelVigilar = d.ema50;
  } else faltantes.push("El diario no tiene una tendencia bajista definida.");

  if (s.tendencia === "ALCISTA") faltantes.push("El semanal sigue alcista: sería operar contra la tendencia mayor.");
  else if (d.tendencia === "BAJISTA") {
    if (s.tendencia === "BAJISTA" || g.tendencia === "BAJISTA") motivos.push("Hay al menos dos marcos bajistas alineados.");
    else faltantes.push("Solo el diario está bajista: falta que acompañe el semanal o el de 4h.");
  }

  if (est.ruptura_con_volumen) motivos.push(`Cierre diario por debajo de ${fmt(est.min20_previo)} con volumen ${numero(d.ratio_volumen || 0, 1)} veces el promedio.`);
  else if (est.retroceso_con_giro) motivos.push("Rebote hasta la media de 20 días rechazado, con giro a la baja en 4h.");
  else if (est.ruptura_al_cierre) faltantes.push(`Hubo cierre diario por debajo de ${fmt(est.min20_previo)}, pero con volumen bajo (${numero(d.ratio_volumen || 0, 1)} veces el promedio).`);
  else {
    const referencia = est.soporte || est.min20;
    faltantes.push("No hay gatillo de venta: ni ruptura bajista con volumen ni rebote rechazado." + (referencia ? ` Falta un cierre diario por debajo de ${fmt(referencia)}.` : ""));
    nivelVigilar = nivelVigilar || referencia;
  }

  if (rr === null) motivos.push("No hay soporte por debajo en el último año.");
  else if (rr >= reglas.rr_minimo) motivos.push(`Relación beneficio/riesgo de ${numero(rr, 1)} a 1 hasta el soporte en ${fmt(est.soporte)}.`);
  else {
    faltantes.push(`El soporte más cercano (${fmt(est.soporte)}) deja una relación beneficio/riesgo de ${numero(Math.max(rr, 0), 1)} a 1; se pide ${numero(reglas.rr_minimo, 1)} a 1.`);
    nivelVigilar = nivelVigilar || est.soporte;
  }

  for (const evento of eventosProximos(calendario, ahoraMs, reglas.horas_escudo_macro)) {
    faltantes.push(`Evento de alto impacto en ${numero(evento.horas_restantes, 0)} horas: ${evento.nombre}. Conviene esperar.`);
  }
  if (avisosCalendario(calendario, ahoraMs).length) faltantes.push("El calendario macro no está al día: no se puede validar la entrada.");

  if (puntaje.total >= reglas.puntaje_entrada) motivos.push(`Puntaje de ${numero(puntaje.total, 1)} sobre 10.`);
  else faltantes.push(`El puntaje (${numero(puntaje.total, 1)}) no llega al mínimo de ${numero(reglas.puntaje_entrada, 1)}.`);

  let veredicto;
  if (!faltantes.length) veredicto = "ENTRADA_VALIDA";
  else if (est.ruptura_al_cierre || est.retroceso_con_giro || puntaje.total >= reglas.puntaje_espera) veredicto = "ESPERAR_CONFIRMACION";
  else veredicto = "VIGILANCIA";
  return {
    lectura: { ...lectura, veredicto, motivos, faltantes, nivel_a_vigilar: nivelVigilar ? { condicion: "cierre_bajo", nivel: nivelVigilar } : null },
    plan,
  };
}
