// Reglas de entrada (compra) y seguimiento de una posición. Port de src/jarvis/veredicto.py.
import { numero, precio as fmt } from "./formato.js";

const RSI_SOBRECOMPRA_EXTREMA = 80;
const PUNTAJE_REDUCIR = 4;

export function evaluarEntrada(lecturas, estructura, puntaje, plan, eventosMacro, reglas, cartera, marcoGatillo, riesgoAbiertoPct = 0) {
  const { semanal: s, diario: d, gatillo: g } = lecturas;
  if (d.tendencia === "SIN_DATOS" || plan === null) {
    return { veredicto: "VIGILANCIA", motivos: [`No hay historia suficiente para evaluar (${d.velas} velas diarias cerradas).`], faltantes: [], nivel_a_vigilar: null };
  }

  const bloqueos = [];
  if (d.tendencia === "BAJISTA" && s.tendencia === "BAJISTA") {
    bloqueos.push("Tendencia bajista en el semanal y en el diario: la estructura va en contra de una compra.");
  }
  if (estructura.ratio_volatilidad !== null && estructura.ratio_volatilidad > reglas.volatilidad_extrema) {
    bloqueos.push(`Volatilidad extrema: el rango diario es ${numero(estructura.ratio_volatilidad, 1)} veces el habitual.`);
  }
  if (estructura.extension_atr !== null && estructura.extension_atr > reglas.sobreextension_atr) {
    bloqueos.push(`Precio sobreextendido: está ${numero(estructura.extension_atr, 1)} ATR por encima de su media de 20 días. No conviene perseguirlo.`);
  }
  if (d.rsi !== null && d.rsi >= RSI_SOBRECOMPRA_EXTREMA) bloqueos.push(`Sobrecompra extrema: RSI diario en ${numero(d.rsi, 0)}.`);
  if (plan.unidades <= 0) bloqueos.push("Con el capital y los límites configurados no alcanza para comprar una unidad.");
  else if (riesgoAbiertoPct + plan.riesgo_pct > cartera.riesgo_total_maximo_pct + 1e-9) {
    bloqueos.push(`Cupo de riesgo agotado: ya hay ${numero(riesgoAbiertoPct, 1)} % en riesgo y el máximo total es ${numero(cartera.riesgo_total_maximo_pct, 1)} %.`);
  }
  if (bloqueos.length) return { veredicto: "NO_OPERAR", motivos: bloqueos, faltantes: [], nivel_a_vigilar: null };

  const motivos = [];
  const faltantes = [];
  let nivel = null;
  const vigilar = (valor) => {
    if (nivel === null && valor !== null && valor !== undefined) nivel = { marco: "diario", condicion: "cierre_sobre", nivel: valor };
  };

  if (d.tendencia === "ALCISTA") motivos.push("El gráfico diario está en tendencia alcista.");
  else if (d.tendencia === "BAJISTA") {
    faltantes.push(`El diario está en tendencia bajista: falta un cierre por encima de la media de 50 días (${fmt(d.ema50)}).`);
    vigilar(d.ema50);
  } else faltantes.push("El diario no tiene una tendencia alcista definida.");

  if (s.tendencia === "BAJISTA") faltantes.push("El semanal sigue bajista: sería operar contra la tendencia mayor.");
  else if (d.tendencia === "ALCISTA") {
    if (s.tendencia === "ALCISTA" || g.tendencia === "ALCISTA") {
      motivos.push(`Acompaña ${s.tendencia === "ALCISTA" ? "el semanal" : `el de ${marcoGatillo}`}: hay al menos dos marcos alineados.`);
    } else faltantes.push(`Solo el diario está alcista: falta que acompañe el semanal o el de ${marcoGatillo}.`);
  }

  const ratio = d.ratio_volumen;
  if (estructura.ruptura_con_volumen) {
    motivos.push(`Cierre diario por encima de ${fmt(estructura.max20_previo)} con volumen ${numero(ratio, 1)} veces el promedio.`);
  } else if (estructura.retroceso_con_giro) {
    motivos.push(`Retroceso a la media de 20 días con giro al alza en el gráfico de ${marcoGatillo}.`);
  } else if (estructura.ruptura_al_cierre) {
    faltantes.push(`Hubo cierre diario por encima de ${fmt(estructura.max20_previo)}, pero con volumen bajo (${numero(ratio || 0, 1)} veces el promedio; se pide ${numero(reglas.volumen_ruptura_minimo, 1)}). Falta una vela con participación.`);
  } else if (estructura.ruptura_intravela) {
    faltantes.push(`El precio superó ${fmt(estructura.max20)} dentro del día, pero todavía no hay cierre diario por encima.`);
    vigilar(estructura.max20);
  } else {
    const referencia = estructura.resistencia || estructura.max20;
    faltantes.push("No hay gatillo de entrada: ni cierre de ruptura con volumen ni retroceso a la media con giro." +
      (referencia ? ` Falta un cierre diario por encima de ${fmt(referencia)}.` : ""));
    vigilar(referencia);
  }

  if (plan.rr === null) motivos.push("No hay resistencia por encima en las últimas 52 semanas.");
  else if (plan.rr >= reglas.rr_minimo) {
    motivos.push(`Relación beneficio/riesgo de ${numero(plan.rr, 1)} a 1 hasta la resistencia en ${fmt(plan.objetivo)}.`);
  } else {
    faltantes.push(`La resistencia más cercana (${fmt(plan.objetivo)}) deja una relación beneficio/riesgo de ${numero(Math.max(plan.rr, 0), 1)} a 1; se pide ${numero(reglas.rr_minimo, 1)} a 1.`);
    vigilar(plan.objetivo);
  }

  for (const evento of eventosMacro) {
    faltantes.push(`Evento de alto impacto en ${numero(evento.horas_restantes, 0)} horas: ${evento.nombre}. Conviene esperar a que pase.`);
  }
  if (puntaje.total >= reglas.puntaje_entrada) motivos.push(`Puntaje de ${numero(puntaje.total, 1)} sobre 10.`);
  else faltantes.push(`El puntaje (${numero(puntaje.total, 1)}) no llega al mínimo de ${numero(reglas.puntaje_entrada, 1)}.`);

  if (!faltantes.length) return { veredicto: "ENTRADA_VALIDA", motivos, faltantes: [], nivel_a_vigilar: null };
  const hayAlgo = estructura.ruptura_al_cierre || estructura.ruptura_intravela || estructura.retroceso_con_giro || puntaje.total >= reglas.puntaje_espera;
  return { veredicto: hayAlgo ? "ESPERAR_CONFIRMACION" : "VIGILANCIA", motivos, faltantes, nivel_a_vigilar: nivel };
}

/** Mantener, subir el stop, reducir o salir. El stop dinámico solo sube. */
export function evaluarPosicion(posicion, precio, lecturaDiaria, puntaje, riesgo) {
  const riesgoInicial = posicion.entrada - posicion.stop_inicial;
  if (riesgoInicial <= 0) throw new Error("El stop inicial debe estar por debajo del precio de entrada.");
  if (posicion.stop_actual < posicion.stop_inicial) throw new Error("El stop actual no puede estar por debajo del stop inicial.");
  const gananciaR = (precio - posicion.entrada) / riesgoInicial;
  const estadoBase = posicion.stop_actual >= posicion.entrada ? "PROTECCION_TRAILING" : "POSICION_ACTIVA";
  const d = lecturaDiaria;

  if (precio <= posicion.stop_actual) {
    return { accion: "SALIR", estado: estadoBase, stop_sugerido: null, ganancia_r: gananciaR, motivos: [`El precio (${fmt(precio)}) tocó el stop (${fmt(posicion.stop_actual)}).`] };
  }
  if (d.ema50 !== null && d.cierre < d.ema50 && d.tendencia === "BAJISTA") {
    return { accion: "SALIR", estado: estadoBase, stop_sugerido: null, ganancia_r: gananciaR,
      motivos: [`Estructura rota: el diario cerró en ${fmt(d.cierre)}, por debajo de la media de 50 días (${fmt(d.ema50)}), y la tendencia pasó a bajista.`] };
  }
  const maximo = Math.max(posicion.maximo_desde_entrada || posicion.entrada, posicion.entrada);
  const activado = (maximo - posicion.entrada) / riesgoInicial >= 1;
  const motivos = [];
  let stopSugerido = null;
  let estado = estadoBase;
  if (activado && d.atr) {
    const candidato = Math.max(maximo - riesgo.multiplicador_atr_cripto * d.atr, posicion.entrada);
    if (candidato >= precio) {
      return { accion: "SALIR", estado: "PROTECCION_TRAILING", stop_sugerido: null, ganancia_r: gananciaR,
        motivos: [`El precio (${fmt(precio)}) ya quedó por debajo del stop dinámico (${fmt(candidato)}).`] };
    }
    estado = "PROTECCION_TRAILING";
    if (candidato > posicion.stop_actual) {
      stopSugerido = candidato;
      motivos.push(`La operación llegó a ganar al menos 1 vez el riesgo inicial: subir el stop de ${fmt(posicion.stop_actual)} a ${fmt(candidato)}.`);
    }
  }
  if (d.ema50 !== null && d.cierre < d.ema50) {
    motivos.push(`El diario cerró por debajo de la media de 50 días (${fmt(d.ema50)}): la estructura se debilita.`);
    return { accion: "REDUCIR", estado, stop_sugerido: stopSugerido, ganancia_r: gananciaR, motivos };
  }
  if (puntaje.total < PUNTAJE_REDUCIR) {
    motivos.push(`La convicción técnica cayó a ${numero(puntaje.total, 1)} sobre 10.`);
    return { accion: "REDUCIR", estado, stop_sugerido: stopSugerido, ganancia_r: gananciaR, motivos };
  }
  if (stopSugerido !== null) return { accion: "SUBIR_STOP", estado, stop_sugerido: stopSugerido, ganancia_r: gananciaR, motivos };
  motivos.push(`La estructura se mantiene y el stop en ${fmt(posicion.stop_actual)} sigue vigente.`);
  return { accion: "MANTENER", estado, stop_sugerido: null, ganancia_r: gananciaR, motivos };
}
