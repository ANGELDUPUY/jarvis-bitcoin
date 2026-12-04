// Jarvis Bitcoin en el celular: todo se calcula en el propio teléfono, sin servidor propio.
import { html, pintar, seguro } from "../html.js";
import { combinarConfig, validarConfig } from "../motor/config.js";
import { analizarBTC } from "../motor/analisis.js";
import { calendarioVacio, cargarCalendario } from "../motor/macro.js";
import { numero, precio as fmt } from "../motor/formato.js";
import { planOperativo } from "../motor/riesgo.js";
import { olvidarCandidatas, procesarCiclo, procesarFalla } from "./alertas.js";
import { Almacen, ErrorDiario } from "./almacen.js";
import { desbloquearAudio, emitir, mantenerPantalla, pantallaEncendida, pantallaEncendidaDisponible, pedirPermiso, permisoNotificaciones } from "./avisos.js";
import { esBitcoin, leerTexto, normalizarTicker, simularCompra, tickersDeAcciones, valuar } from "./cartera.js";
import { refrescarMercado } from "./datos.js";
import { leerNumero } from "./entrada.js";
import { crearGrafico, MARCOS_GRAFICO } from "./grafico.js";
import { crearGraficoCartera } from "./graficoCartera.js";
import { instantanea, marcasSobrePuntos, PERIODOS, puntosBtc, resumenSerie, serie, SERIES, ventanaDe } from "./historial.js";
import { cierreAnteriorMs, descargarPrecios, precioDe, simboloUsd, tocaActualizar } from "./precios.js";
import { seguirOperacion } from "./seguimiento.js";
import { cabecera, carteraAbajo, carteraArriba, carteraSinDatos, hace, resultadoCalculadora, resultadoSimulacion, vistaDiario, vistaMas, vistaSenales } from "./vistas.js";

const INTERVALO_MS = 60000;
const HUECO_MS = 4 * 60000; // si pasó más que esto entre lecturas, la app estuvo dormida
const $ = (selector) => document.querySelector(selector);

function configDe(almacen) {
  try {
    return validarConfig(combinarConfig(almacen.estado.config));
  } catch {
    return combinarConfig(); // ajustes guardados dañados: se vuelve a los de fábrica
  }
}

const almacen = new Almacen();
const app = {
  almacen, cfg: configDe(almacen), calendario: calendarioVacio(),
  mercado: null, analisis: null, senales: [], seguimientos: {},
  error: null, cargando: false, ultimo: 0, vista: "senales", marco: "gatillo", grafico: null,
  abiertos: new Set(), instalable: null,
  precios: almacen.estado.precios, // últimos precios de la cartera: { cedears, mep, momento_acciones, momento_dolar, intento_fallido }
  valuacion: null, errorCartera: null, avisoCartera: null,
  evolucion: { modo: "capital", serie: "total", periodo: "todo", pintado: "", cambio: false }, graficoCartera: null,
};
const REINTENTO_CARTERA_MS = 2 * 60000; // si falla el servicio de precios, no insistir cada minuto

// --- Avisos en pantalla ---------------------------------------------------------------------------------

function cartel(aviso) {
  const contenedor = $("#avisos");
  const el = document.createElement("div");
  el.className = `aviso p${aviso.prioridad}`;
  el.setAttribute("role", aviso.prioridad >= 5 ? "alert" : "status");
  pintar(el, html`<div><strong>${aviso.titulo}</strong><p>${aviso.mensaje}</p></div><button type="button" aria-label="Cerrar aviso">×</button>`);
  el.querySelector("button").addEventListener("click", () => el.remove());
  contenedor.prepend(el);
  while (contenedor.children.length > 4) contenedor.lastElementChild.remove();
  if (aviso.prioridad < 5) setTimeout(() => el.remove(), 20000); // los de máxima prioridad esperan a que los toques
}

const avisar = (aviso) => emitir(aviso, cartel);
const mensaje = (texto, prioridad = 2) => cartel({ titulo: texto, mensaje: "", prioridad });

// --- Ciclo de lectura -----------------------------------------------------------------------------------

function analizar(ahoraMs) {
  const { velas, mercado } = app.mercado;
  const riesgoAbiertoPct = (app.almacen.riesgoAbiertoUsd() / app.cfg.cartera.capital_usd) * 100;
  app.analisis = analizarBTC({ velas, precio: mercado.precio, ahoraMs, cfg: app.cfg, calendario: app.calendario, riesgoAbiertoPct, momentoPrecioMs: mercado.momento });
  const { swing, intradia } = app.analisis.perfiles;
  const precio = app.analisis.informe.precio;
  app.senales = [
    { perfil: "swing", lado: "long", lectura: { ...swing.lectura, precio }, plan: swing.plan },
    { perfil: "swing", lado: "short", lectura: swing.corto.lectura, plan: swing.corto.plan },
    { perfil: "intradia", lado: "long", lectura: intradia.lectura, plan: intradia.plan },
    { perfil: "intradia", lado: "short", lectura: intradia.corto.lectura, plan: intradia.corto.plan },
  ];
  app.seguimientos = {};
  for (const op of app.almacen.abiertas()) app.seguimientos[op.id] = seguirOperacion(op, app.analisis, velas, app.cfg, app.calendario, ahoraMs);
}

async function vigilar(ahoraMs) {
  let estado = app.almacen.estado.alertas;
  const ultimo = app.almacen.estado.ultimo_ciclo;
  if (ultimo && ahoraMs - ultimo > HUECO_MS) estado = olvidarCandidatas(estado);
  const operaciones = app.almacen.abiertas().map((op) => ({ ...op, seguimiento: app.seguimientos[op.id] }));
  const r = procesarCiclo(estado, { senales: app.senales, operaciones }, app.cfg.alertas, ahoraMs);
  guardarAlertas(r.estado, ahoraMs);
  for (const aviso of r.avisos) await avisar(aviso);
}

function guardarAlertas(estado, ahoraMs) {
  app.almacen.estado.alertas = estado;
  app.almacen.estado.ultimo_ciclo = ahoraMs;
  app.almacen.guardar();
}

async function actualizar({ forzar = false } = {}) {
  if (app.cargando) return;
  app.cargando = true;
  pintarEstado();
  const ahora = Date.now();
  try {
    app.mercado = await refrescarMercado(app.mercado, { ahoraMs: ahora });
    analizar(ahora);
    app.error = null;
    app.ultimo = ahora;
    await vigilar(ahora);
  } catch (error) {
    app.error = error.message || "Error desconocido.";
    const r = procesarFalla(app.almacen.estado.alertas, app.error, ahora);
    guardarAlertas(r.estado, app.almacen.estado.ultimo_ciclo ?? ahora);
    for (const aviso of r.avisos) await avisar(aviso);
  }
  await actualizarCartera({ forzar }); // aparte: un fallo de Binance no frena la cartera, ni al revés
  valuarCartera();
  registrarCartera();
  app.cargando = false;
  render();
}

/** Guarda una foto del valor de la cartera para el gráfico de evolución (como máximo una cada 5 minutos). */
function registrarCartera({ forzar = false } = {}) {
  if (carteraSinDatos(app)) return;
  const ahora = Date.now();
  app.almacen.registrarInstantanea(instantanea(app.valuacion, ahora), ahora, { forzar });
}

// --- Cartera: precios que se actualizan solos -----------------------------------------------------------

function pedidoCartera() {
  const c = app.almacen.estado.cartera;
  return { tickers: tickersDeAcciones(c), necesitaDolar: c.efectivo.ars > 0 }; // Bitcoin no se pide como CEDEAR: su precio viene de Binance
}

async function actualizarCartera({ forzar = false } = {}) {
  const { tickers, necesitaDolar } = pedidoCartera();
  if (!tickers.length && !necesitaDolar) { app.errorCartera = null; app.avisoCartera = null; return; }
  const ahora = Date.now();
  const p = app.precios ?? {};
  const toca = tocaActualizar({
    ultimoMs: tickers.length ? p.momento_acciones : p.momento_dolar, ahoraMs: ahora,
    simbolosPedidos: tickers.map(simboloUsd), simbolosTenidos: Object.keys(p.cedears ?? {}), forzar,
  }) || (necesitaDolar && !p.mep);
  if (!toca) return;
  if (!forzar && p.intento_fallido && ahora - p.intento_fallido < REINTENTO_CARTERA_MS) return;
  const r = await descargarPrecios({ tickers, necesitaDolar });
  const nuevo = { ...p, cedears: { ...(p.cedears ?? {}) } };
  if (r.cedears) { Object.assign(nuevo.cedears, r.cedears); nuevo.momento_acciones = ahora; }
  if (r.mep) { nuevo.mep = r.mep; nuevo.momento_dolar = ahora; }
  nuevo.intento_fallido = r.errores.length ? ahora : null;
  app.precios = nuevo;
  app.errorCartera = r.errores.length ? r.errores.join(" ") : null;
  // Un ticker que el servicio no conoce (mal escrito o sin CEDEAR en dólares) se avisa en lugar de quedar mudo.
  const ausentes = r.cedears ? tickers.filter((t) => !(simboloUsd(t) in r.cedears)) : [];
  app.avisoCartera = ausentes.length ? `No encontré el CEDEAR en dólares de ${ausentes.join(", ")} (${ausentes.map(simboloUsd).join(", ")}). Revisá el ticker.` : null;
  app.almacen.guardarPrecios(nuevo);
}

function valuarCartera() {
  app.valuacion = valuar(app.almacen.estado.cartera, { cedears: app.precios?.cedears ?? {}, mep: app.precios?.mep ?? null, btc: app.mercado?.mercado.precio ?? null, btc_pct: app.mercado?.mercado.cambio_24h_pct ?? null });
}

/** Vuelve a calcular con los datos ya bajados (después de cambiar un ajuste o una operación). */
function recalcular() {
  if (app.mercado) {
    try {
      analizar(Date.now());
    } catch (error) {
      app.error = error.message;
    }
  }
  render();
  if (app.vista === "mas") renderMas();
}

// --- Pantallas ------------------------------------------------------------------------------------------

function pintarEstado() {
  const el = $("#estado");
  const ahora = Date.now();
  el.classList.toggle("sin-conexion", Boolean(app.error));
  if (app.cargando) el.textContent = "Actualizando…";
  else if (app.error) el.textContent = app.ultimo ? `Sin conexión · último dato ${hace(app.ultimo, ahora)}` : "Sin conexión con Binance";
  else if (app.ultimo) el.textContent = `Actualizado ${hace(app.ultimo, ahora)} · cada minuto con la app abierta`;
  else el.textContent = "Conectando con Binance…";
}

function niveles() {
  const lista = app.almacen.abiertas().flatMap((op) => [
    { precio: op.entrada, titulo: `#${op.id} entrada`, color: "tenue", tipo: "entrada" },
    { precio: op.stop_actual, titulo: `#${op.id} stop`, color: "critico", tipo: "stop" },
  ]);
  const resistencia = app.analisis?.informe.estructura.resistencia;
  if (resistencia) lista.push({ precio: resistencia, titulo: "Resistencia", color: "acento", tipo: "nivel" });
  return lista;
}

function actualizarGrafico(encuadrar = false) {
  if (!app.grafico || !app.mercado) return;
  app.grafico.mostrar(app.mercado.velas[app.marco], app.marco, encuadrar);
  app.grafico.niveles(niveles());
}

function render() {
  pintar($("#precio"), cabecera(app));
  pintar($("#v-senales"), vistaSenales(app));
  pintar($("#v-diario"), vistaDiario(app));
  valuarCartera();
  pintar($("#cartera-arriba"), carteraArriba(app, Date.now()));
  pintar($("#cartera-abajo"), carteraAbajo(app));
  actualizarEvolucion(false);
  const abiertas = app.almacen.abiertas().length;
  const insignia = $("#cuenta-diario");
  insignia.textContent = abiertas;
  insignia.hidden = abiertas === 0;
  // Pestaña Señales: una marca si alguna señal está en nivel de aviso.
  const activa = app.senales.some((s) => s.lectura.puntaje !== null && s.lectura.puntaje >= app.cfg.alertas.umbral && !["NO_OPERAR", "SIN_DATOS"].includes(s.lectura.veredicto));
  $("#marca-senales").hidden = !activa;
  actualizarGrafico(false);
  pintarEstado();
}

const dinero = (x) => `USD ${numero(x, 2)}`;
const conSigno = (x, dec = 2) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${numero(Math.abs(x), dec)}`;
const claseSigno = (x) => (x > 0 ? "sube" : x < 0 ? "baja" : "");

const MODOS_EVOLUCION = [["capital", "Mi capital"], ["precios", "Precio de cada activo"]];
const NOMBRE_PERIODO = { dia: "las últimas 24 h", semana: "los últimos 7 días", mes: "los últimos 30 días", todo: "todo el período" };
const nombrePeriodo = () => (app.evolucion.periodo === "todo" && app.evolucion.modo === "precios" ? (app.evolucion.serie === "BTC" ? "el último año" : "todo lo que registró la app") : NOMBRE_PERIODO[app.evolucion.periodo]);

/** Filtros disponibles según el modo y lo que tenés cargado: [[clave, título]]. */
function filtrosEvolucion() {
  const v = app.valuacion;
  if (app.evolucion.modo === "precios") {
    return [...(v?.posiciones ?? []).map((p) => [p.ticker, p.ticker]), ...(v?.bitcoin ? [["BTC", "Bitcoin"]] : [])];
  }
  const e = app.almacen.estado.cartera.efectivo;
  return SERIES.filter(([k]) => (k === "acciones" ? v?.posiciones.length : k === "btc" ? v?.bitcoin : k === "pesos" ? e.ars > 0 : true));
}

/** Puntos del gráfico según el modo: tu capital en dólares, o el precio de un activo (Bitcoin desde sus velas). */
function puntosEvolucion(ahora) {
  const { modo, serie: elegida, periodo } = app.evolucion;
  const historial = app.almacen.estado.historial_cartera;
  if (modo === "capital") return serie(historial, elegida, periodo, ahora);
  if (elegida === "BTC") return puntosBtc(app.mercado?.velas, periodo, ahora, app.mercado?.mercado.precio);
  const puntos = serie(historial, `px:${elegida}`, periodo, ahora);
  // Con el cierre anterior y el precio de hoy, la acción ya muestra el movimiento del día aunque la app recién empiece a guardar fotos.
  const pos = app.valuacion?.posiciones.find((p) => p.ticker === elegida);
  if (pos?.precio > 0 && Number.isFinite(pos.var_dia_pct)) {
    const cierre = cierreAnteriorMs(ahora);
    if (ahora - cierre <= ventanaDe(periodo) && cierre < (puntos[0]?.t ?? ahora)) puntos.unshift({ t: cierre, valor: pos.precio / (1 + pos.var_dia_pct / 100) });
    if (puntos.length === 1) puntos.push({ t: ahora, valor: pos.precio });
  }
  return puntos;
}

/** Precio al que compraste el activo elegido (promedio de las compras con precio), para dibujarlo como línea. */
function precioDeCompra() {
  const v = app.valuacion;
  const activo = app.evolucion.serie === "BTC" ? v?.bitcoin : v?.posiciones.find((p) => p.ticker === app.evolucion.serie);
  return activo?.promedio > 0 ? activo.promedio : null;
}

function pintarFiltrosEvolucion() {
  const filtros = filtrosEvolucion();
  if (!filtros.some(([k]) => k === app.evolucion.serie)) {
    app.evolucion.serie = (app.evolucion.modo === "precios" && filtros.find(([k]) => k === "BTC")?.[0]) || filtros[0]?.[0] || "total";
  }
  const { modo, serie: elegida, periodo } = app.evolucion;
  const clave = JSON.stringify([modo, elegida, periodo, filtros]);
  if (clave === app.evolucion.pintado) return;
  app.evolucion.pintado = clave;
  pintar($("#evol-modo"), html`${MODOS_EVOLUCION.map(([k, t]) => html`<button type="button" data-evol-modo="${k}" aria-pressed="${k === app.evolucion.modo}">${t}</button>`)}`);
  pintar($("#evol-series"), html`${filtros.map(([k, t]) => html`<button type="button" class="chip-boton" data-evol-serie="${k}" aria-pressed="${k === app.evolucion.serie}">${t}</button>`)}`);
  pintar($("#evol-periodos"), html`${PERIODOS.map(([k, t]) => html`<button type="button" class="chip-boton" data-evol-periodo="${k}" aria-pressed="${k === app.evolucion.periodo}">${t}</button>`)}`);
}

/** Gráfico de evolución. El lienzo se crea recién cuando la pestaña está a la vista (necesita tamaño). */
function actualizarEvolucion(encuadrar) {
  const tarjeta = $("#cartera-evolucion");
  tarjeta.hidden = carteraSinDatos(app);
  if (tarjeta.hidden) return;
  pintarFiltrosEvolucion();
  const ahora = Date.now();
  const precios = app.evolucion.modo === "precios";
  const puntos = puntosEvolucion(ahora);
  const r = resumenSerie(puntos);
  const lienzo = $("#evol-grafico");
  const texto = $("#evol-resumen");
  $("#evol-nota").textContent = precios
    ? "Es el precio del activo en dólares, sin importar cuánto tenés. La línea punteada es tu precio de compra promedio. Bitcoin muestra su historia completa; las acciones se van dibujando con la app abierta (una foto cada 5 minutos). Verde: por encima del precio con que arranca el período; rojo: por debajo."
    : "Se arma con fotos del valor cada 5 minutos mientras la app está abierta: si la cerrás, no registra lo que pasó. Las marcas ● (Compra, Saldos, Carga) indican que cambiaste la cartera: ese salto es una carga tuya, no una ganancia. Verde: por encima del valor con que arranca el período; rojo: por debajo.";
  lienzo.hidden = !r;
  if (!r) {
    pintar(texto, html`Todavía hay pocos datos de este filtro: se dibuja con la segunda foto, unos 5 minutos después de la primera, con la app abierta.`);
    return;
  }
  const nombre = (filtrosEvolucion().find(([k]) => k === app.evolucion.serie) ?? [, "Total"])[1];
  const compra = precios ? precioDeCompra() : null;
  const sobreCompra = compra ? ((r.fin - compra) / compra) * 100 : null;
  pintar(texto, html`<strong>${nombre}</strong> en ${nombrePeriodo()}: <strong class="${claseSigno(r.cambio)}">${r.cambio_pct === null ? "" : `${conSigno(r.cambio_pct)} %`}</strong> (${dinero(r.inicio)} → ${dinero(r.fin)}). Mínimo ${dinero(r.min)} · máximo ${dinero(r.max)}.${compra ? html` Tu compra promedio: ${dinero(compra)}; hoy está <strong class="${claseSigno(sobreCompra)}">${conSigno(sobreCompra)} %</strong> ${sobreCompra >= 0 ? "por encima" : "por debajo"}.` : ""}`);
  if (app.vista !== "cartera") return;
  app.graficoCartera ??= crearGraficoCartera(lienzo);
  const marcas = precios ? [] : marcasSobrePuntos(app.almacen.estado.eventos_cartera, puntos);
  app.graficoCartera.mostrar(puntos, marcas, encuadrar || app.evolucion.cambio, r.hasta - r.desde > 3 * 86400000 ? "dias" : "horas", compra ? [{ precio: compra, titulo: "Tu compra" }] : [], precios ? "precio" : "capital");
  app.evolucion.cambio = false;
}

function renderMas() {
  pintar($("#v-mas"), vistaMas(app, {
    permiso: permisoNotificaciones(), pantallaDisponible: pantallaEncendidaDisponible(), pantalla: pantallaEncendida(),
    persistente: app.almacen.persistente, instalable: Boolean(app.instalable),
  }));
  calcular();
}

function calcular() {
  const form = $("#form-calc");
  const destino = $("#resultado-calc");
  if (!form || !destino) return;
  const entrada = leerNumero(form.entrada.value);
  const stop = leerNumero(form.stop.value);
  if (!Number.isFinite(entrada) || !Number.isFinite(stop)) { pintar(destino, html`<p class="nota">Completá el precio de entrada y el stop.</p>`); return; }
  pintar(destino, resultadoCalculadora(planOperativo(entrada, null, "swing", app.cfg, stop)));
}

function mostrarVista(nombre) {
  app.vista = nombre;
  for (const v of ["senales", "cartera", "grafico", "diario", "mas"]) {
    $(`#v-${v}`).hidden = v !== nombre;
    const boton = document.querySelector(`[data-vista="${v}"]`);
    if (v === nombre) boton.setAttribute("aria-current", "page"); else boton.removeAttribute("aria-current");
  }
  if (nombre === "grafico") {
    app.grafico ??= crearGrafico($("#grafico"), $("#lectura-grafico"));
    actualizarGrafico(true);
  }
  if (nombre === "mas") renderMas();
  if (nombre === "cartera") actualizarEvolucion(true);
  window.scrollTo(0, 0);
}

// --- Diálogos -------------------------------------------------------------------------------------------

function abrirDialogo(plantilla, alEnviar) {
  const dialogo = $("#dialogo");
  pintar(dialogo, plantilla);
  const form = dialogo.querySelector("form");
  form.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    try {
      await alEnviar(new FormData(form));
      dialogo.close();
    } catch (error) {
      dialogo.querySelector(".error").textContent = error.message;
    }
  });
  dialogo.querySelector("[data-cancelar]").addEventListener("click", () => dialogo.close());
  dialogo.showModal();
}

const numeroObligatorio = (datos, nombre, etiqueta) => {
  const n = leerNumero(datos.get(nombre));
  if (!Number.isFinite(n)) throw new ErrorDiario(`${etiqueta}: escribí un número.`);
  return n;
};

function dialogoRegistrar(previo) {
  abrirDialogo(html`<form method="dialog" class="formulario" novalidate>
    <h2>Registrar compra</h2>
    <label>Tipo<select name="modo"><option value="simulada">Simulada (práctica)</option><option value="real">Real (la hice en mi exchange)</option></select></label>
    <label>Perfil<select name="perfil"><option value="swing"${previo.perfil === "swing" ? seguro(" selected") : ""}>Swing (días)</option><option value="intradia"${previo.perfil === "intradia" ? seguro(" selected") : ""}>Intradía (horas)</option></select></label>
    <label>Precio de entrada<input name="entrada" inputmode="decimal" value="${previo.entrada ?? ""}"></label>
    <label>Stop (por debajo)<input name="stop" inputmode="decimal" value="${previo.stop ?? ""}"></label>
    <label>Cantidad (BTC)<input name="unidades" inputmode="decimal" value="${previo.unidades ?? ""}"></label>
    <label>Nota (opcional)<input name="nota" maxlength="500"></label>
    <p class="error" role="alert"></p>
    <div class="acciones"><button type="button" class="boton" data-cancelar>Cancelar</button><button class="boton primario" type="submit">Guardar</button></div>
  </form>`, (datos) => {
    const { advertencias } = app.almacen.abrirOperacion({
      modo: datos.get("modo"), perfil: datos.get("perfil"), entrada: numeroObligatorio(datos, "entrada", "Entrada"),
      stop: numeroObligatorio(datos, "stop", "Stop"), unidades: numeroObligatorio(datos, "unidades", "Cantidad"), nota: datos.get("nota"),
    }, Date.now(), app.cfg);
    recalcular();
    mensaje("Compra registrada. Con la app abierta, Jarvis la sigue y te avisa si hay que subir el stop o salir.");
    for (const a of advertencias) cartel({ titulo: "Ojo con el tamaño", mensaje: a, prioridad: 4 });
  });
}

function dialogoCerrar(op, precioSugerido) {
  abrirDialogo(html`<form method="dialog" class="formulario" novalidate>
    <h2>Cerrar operación #${op.id}</h2>
    <label>Precio de salida<input name="salida" inputmode="decimal" value="${precioSugerido ? Math.round(precioSugerido * 100) / 100 : ""}"></label>
    <label>Motivo (opcional)<input name="motivo" maxlength="200" placeholder="Objetivo, stop, cambió el análisis…"></label>
    <p class="error" role="alert"></p>
    <div class="acciones"><button type="button" class="boton" data-cancelar>Cancelar</button><button class="boton primario" type="submit">Cerrar operación</button></div>
  </form>`, (datos) => {
    app.almacen.cerrarOperacion(op.id, numeroObligatorio(datos, "salida", "Salida"), datos.get("motivo"), Date.now());
    recalcular();
    mensaje("Operación cerrada.");
  });
}

function dialogoStop(op) {
  abrirDialogo(html`<form method="dialog" class="formulario" novalidate>
    <h2>Subir el stop de #${op.id}</h2>
    <p class="nota">Stop actual: ${fmt(op.stop_actual)}. Solo puede subir.</p>
    <label>Nuevo stop<input name="stop" inputmode="decimal"></label>
    <p class="error" role="alert"></p>
    <div class="acciones"><button type="button" class="boton" data-cancelar>Cancelar</button><button class="boton primario" type="submit">Guardar</button></div>
  </form>`, (datos) => {
    app.almacen.moverStop(op.id, numeroObligatorio(datos, "stop", "Stop"));
    recalcular();
    mensaje(op.modo === "real" ? "Stop actualizado. Movelo también en tu exchange." : "Stop actualizado.");
  });
}

// --- Diálogos de la cartera -----------------------------------------------------------------------------

/**
 * Después de cambiar la cartera: se muestra ya, los precios se piden en el momento (sin esperar el ciclo) y se deja
 * una marca en el gráfico de evolución, para que el salto de la carga no se confunda con una ganancia.
 */
function cambioDeCartera(motivo) {
  app.almacen.registrarEvento(motivo, Date.now());
  render();
  actualizarCartera({ forzar: true }).then(() => { valuarCartera(); registrarCartera({ forzar: true }); render(); });
}

const textoOpcional = (datos, nombre, etiqueta) => (String(datos.get(nombre) ?? "").trim() ? numeroObligatorio(datos, nombre, etiqueta) : null);

function dialogoCompra() {
  abrirDialogo(html`<form method="dialog" class="formulario" novalidate>
    <h2>Agregar una compra</h2>
    <label>Ticker (sin la D final; Bitcoin: BTC)<input name="ticker" autocapitalize="characters" autocomplete="off" placeholder="SPY o BTC"></label>
    <label>Cantidad (de CEDEAR, o de BTC)<input name="cantidad" inputmode="decimal"></label>
    <label>Precio unitario (USD)<input name="precio" inputmode="decimal"></label>
    <label>Total que pagaste con comisión (opcional)<input name="total" inputmode="decimal"></label>
    <p class="nota">Si cargás el total, el resultado cuenta la comisión. Si no, se calcula cantidad × precio.</p>
    <p class="error" role="alert"></p>
    <div class="acciones"><button type="button" class="boton" data-cancelar>Cancelar</button><button class="boton primario" type="submit">Guardar</button></div>
  </form>`, (datos) => {
    app.almacen.agregarCompra({
      ticker: datos.get("ticker"), cantidad: numeroObligatorio(datos, "cantidad", "Cantidad"),
      precio: numeroObligatorio(datos, "precio", "Precio"), total: textoOpcional(datos, "total", "Total"),
    }, Date.now());
    cambioDeCartera(`Compra ${normalizarTicker(datos.get("ticker"))}`);
    mensaje("Compra agregada.");
  });
}

function dialogoEfectivo() {
  const e = app.almacen.estado.cartera.efectivo;
  abrirDialogo(html`<form method="dialog" class="formulario" novalidate>
    <h2>Tus saldos</h2>
    <label>Dólares para acciones (USD)<input name="usd" inputmode="decimal" value="${e.usd}"></label>
    <label>Pesos ($)<input name="ars" inputmode="decimal" value="${e.ars}"></label>
    <label>USDT<input name="usdt" inputmode="decimal" value="${e.usdt}"></label>
    <label>Bitcoin sin precio de compra (cantidad de BTC)<input name="btc" inputmode="decimal" value="${e.btc}"></label>
    <label>…o el valor de tu Bitcoin hoy, en USD (opcional)<input name="btc_usd" inputmode="decimal" placeholder="Reemplaza a la cantidad"></label>
    <p class="nota">Si indicás el valor en USD, Jarvis calcula la cantidad con el precio actual de Bitcoin. Las compras de Bitcoin con su precio se cargan con «+ Compra» (ticker BTC).</p>
    <p class="error" role="alert"></p>
    <div class="acciones"><button type="button" class="boton" data-cancelar>Cancelar</button><button class="boton primario" type="submit">Guardar</button></div>
  </form>`, (datos) => {
    const saldo = (nombre, etiqueta) => textoOpcional(datos, nombre, etiqueta) ?? 0;
    let btc = saldo("btc", "Bitcoin");
    const btcUsd = textoOpcional(datos, "btc_usd", "Valor de Bitcoin");
    if (btcUsd !== null) btc = cantidadDeBtc(btcUsd);
    app.almacen.fijarEfectivo({ usd: saldo("usd", "Dólares"), ars: saldo("ars", "Pesos"), usdt: saldo("usdt", "USDT"), btc });
    cambioDeCartera("Saldos");
    mensaje("Saldos guardados.");
  });
}

/** Convierte un valor en dólares a cantidad de BTC con el precio de este momento (8 decimales, como Bitcoin). */
function cantidadDeBtc(usd) {
  const precio = app.mercado?.mercado.precio;
  if (!(precio > 0)) throw new ErrorDiario("Esperá un momento a que cargue el precio de Bitcoin y probá de nuevo.");
  return Math.round((usd / precio) * 1e8) / 1e8;
}

function dialogoImportarTexto() {
  abrirDialogo(html`<form method="dialog" class="formulario" novalidate>
    <h2>Pegar mi cartera</h2>
    <p class="nota">Una línea por dato. <strong>Esto reemplaza tu cartera y tus saldos actuales.</strong></p>
    <label>Tu cartera<textarea name="texto" rows="11" spellcheck="false" autocapitalize="off" placeholder="SPY 100 13,02 1309,88&#10;NVDA 100 7 704,24&#10;BTC 0,0179 55896,33 1000&#10;BTC 0,0289&#10;efectivo USD 14800&#10;efectivo ARS 8200000&#10;efectivo USDT 553"></textarea></label>
    <p class="nota">Compras: TICKER cantidad precio [total pagado]. Saldos: «efectivo USD|ARS|USDT monto». Bitcoin: «BTC cantidad precio [total]» (una compra), «BTC cantidad» (sin precio de compra) o «BTC USD valor».</p>
    <p class="error" role="alert"></p>
    <div class="acciones"><button type="button" class="boton" data-cancelar>Cancelar</button><button class="boton primario" type="submit">Importar</button></div>
  </form>`, (datos) => {
    const r = leerTexto(datos.get("texto"));
    if (r.errores.length) throw new ErrorDiario(r.errores.slice(0, 3).map((x) => `Línea ${x.linea}: ${x.motivo}`).join(" "));
    if (!r.compras.length && !Object.keys(r.efectivo).length) throw new ErrorDiario("No encontré nada para importar.");
    const c = app.almacen.estado.cartera;
    if ((c.compras.length || Object.values(c.efectivo).some(Boolean)) && !confirm("Esto reemplaza tu cartera y tus saldos actuales. ¿Seguir?")) return;
    const { btc_usd: btcUsd, ...saldos } = r.efectivo;
    if (btcUsd !== undefined) saldos.btc = cantidadDeBtc(btcUsd);
    app.almacen.reemplazarCartera(r.compras, saldos, Date.now());
    cambioDeCartera("Carga");
    mensaje(`Cartera importada: ${r.compras.length} compras.`);
  });
}

/** «¿Y si compro?»: calcula el reparto resultante sin guardar nada. */
function dialogoSimulador() {
  const dialogo = $("#dialogo");
  const saldo = app.almacen.estado.cartera.efectivo.usd;
  pintar(dialogo, html`<form method="dialog" class="formulario" novalidate>
    <h2>¿Y si compro?</h2>
    <p class="nota">Tu saldo en dólares: ${dinero(saldo)}. Esto es solo un cálculo: no guarda nada y no es una recomendación.</p>
    <label>Ticker (sin la D final)<input name="ticker" autocapitalize="characters" autocomplete="off" placeholder="SPY"></label>
    <label>Cantidad de CEDEAR<input name="cantidad" inputmode="decimal"></label>
    <label>Precio unitario en USD (vacío = precio de mercado)<input name="precio" inputmode="decimal"></label>
    <p class="error" role="alert"></p>
    <div id="resultado-sim" aria-live="polite"></div>
    <div class="acciones"><button type="button" class="boton" data-cancelar>Cerrar</button><button class="boton primario" type="submit">Calcular</button></div>
  </form>`);
  const form = dialogo.querySelector("form");
  const error = dialogo.querySelector(".error");
  form.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    error.textContent = "";
    try {
      const ticker = normalizarTicker(form.ticker.value);
      const cantidad = leerNumero(form.cantidad.value);
      if (!Number.isFinite(cantidad)) throw new ErrorDiario("Cantidad: escribí un número.");
      const mercado = { cedears: { ...(app.precios?.cedears ?? {}) }, mep: app.precios?.mep ?? null, btc: app.mercado?.mercado.precio ?? null, btc_pct: app.mercado?.mercado.cambio_24h_pct ?? null };
      let precio = String(form.precio.value).trim() ? leerNumero(form.precio.value) : null;
      if (precio !== null && !Number.isFinite(precio)) throw new ErrorDiario("Precio: escribí un número.");
      if (precio === null && esBitcoin(ticker)) {
        precio = app.mercado?.mercado.precio ?? null; // Bitcoin: el precio sale de Binance, no de un CEDEAR
        if (precio === null) throw new ErrorDiario("Todavía no cargó el precio de Bitcoin. Esperá un momento o escribilo vos.");
      } else if (precio === null) {
        if (!mercado.cedears[simboloUsd(ticker)]) Object.assign(mercado.cedears, (await descargarPrecios({ tickers: [ticker], necesitaDolar: false })).cedears ?? {});
        precio = precioDe(mercado.cedears[simboloUsd(ticker)]);
        if (precio === null) throw new ErrorDiario(`No encontré el precio de ${ticker} (${simboloUsd(ticker)}). Escribilo vos en el campo de precio.`);
      }
      pintar(dialogo.querySelector("#resultado-sim"), resultadoSimulacion(simularCompra(app.almacen.estado.cartera, mercado, { ticker, cantidad, precio }, Date.now())));
    } catch (e) {
      error.textContent = e.message;
    }
  });
  dialogo.querySelector("[data-cancelar]").addEventListener("click", () => dialogo.close());
  dialogo.showModal();
}

// --- Acciones -------------------------------------------------------------------------------------------

function descargarArchivo(nombre, texto) {
  const url = URL.createObjectURL(new Blob([texto], { type: "application/json" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: nombre });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const acciones = {
  registrar(el) {
    const s = app.senales.find((x) => x.perfil === el.dataset.perfil && x.lado === "long");
    dialogoRegistrar({ perfil: el.dataset.perfil, entrada: s?.plan ? Math.round(s.plan.entrada * 100) / 100 : "", stop: s?.plan ? Math.round(s.plan.stop * 100) / 100 : "", unidades: s?.plan?.unidades ?? "" });
  },
  nueva() {
    dialogoRegistrar({ perfil: "swing", entrada: app.mercado ? Math.round(app.mercado.mercado.precio * 100) / 100 : "", stop: "", unidades: "" });
  },
  "compra-nueva": dialogoCompra,
  efectivo: dialogoEfectivo,
  "importar-texto": dialogoImportarTexto,
  simular: dialogoSimulador,
  "quitar-compra"(el) {
    if (!confirm("¿Quitar esta compra de la cartera?")) return;
    app.almacen.quitarCompra(Number(el.dataset.id));
    cambioDeCartera("Quitó compra");
  },
  "subir-stop": (el) => dialogoStop(app.almacen.operacion(Number(el.dataset.id))),
  cerrar: (el) => dialogoCerrar(app.almacen.operacion(Number(el.dataset.id)), Number(el.dataset.precio)),
  "usar-stop"(el) {
    const op = app.almacen.moverStop(Number(el.dataset.id), Number(el.dataset.valor));
    recalcular();
    mensaje(op.modo === "real" ? "Stop actualizado. Movelo también en tu exchange." : "Stop actualizado.");
  },
  async permiso() {
    await pedirPermiso();
    renderMas();
  },
  "probar-aviso"(el) {
    const prioridad = Number(el.dataset.prioridad);
    avisar({ titulo: `Aviso de prueba · prioridad ${prioridad}`, mensaje: "Así suena y vibra un aviso de este nivel. Cuanto más alto el puntaje, más fuerte y más seguido.", prioridad });
  },
  exportar() {
    descargarArchivo(`jarvis-copia-${new Date().toISOString().slice(0, 10)}.json`, app.almacen.exportar());
    mensaje("Copia guardada en tus descargas.");
  },
  importar: () => $("#archivo").click(),
  async instalar() {
    const evento = app.instalable;
    app.instalable = null;
    await evento?.prompt();
    renderMas();
  },
};

document.addEventListener("click", async (evento) => {
  desbloquearAudio();
  const el = evento.target.closest("[data-accion]");
  if (el && acciones[el.dataset.accion]) {
    try {
      await acciones[el.dataset.accion](el);
    } catch (error) {
      mensaje(error.message, 4);
    }
    return;
  }
  const pestana = evento.target.closest("[data-vista]");
  if (pestana) mostrarVista(pestana.dataset.vista);
  const chipEvolucion = evento.target.closest("[data-evol-modo], [data-evol-serie], [data-evol-periodo]");
  if (chipEvolucion) {
    const d = chipEvolucion.dataset;
    if (d.evolModo) { app.evolucion.modo = d.evolModo; app.evolucion.serie = ""; app.evolucion.periodo = d.evolModo === "precios" ? "semana" : "todo"; } // cada modo arranca con su filtro y período más útiles
    else if (d.evolSerie) app.evolucion.serie = d.evolSerie;
    else app.evolucion.periodo = d.evolPeriodo;
    app.evolucion.cambio = true; // el gráfico se vuelve a encuadrar
    actualizarEvolucion(true);
  }
  const marco = evento.target.closest("[data-marco]");
  if (marco) {
    app.marco = marco.dataset.marco;
    document.querySelectorAll("[data-marco]").forEach((b) => b.setAttribute("aria-pressed", String(b === marco)));
    actualizarGrafico(true);
  }
});

// Las secciones plegables recuerdan si la persona las abrió o cerró, aunque la pantalla se repinte cada minuto.
document.addEventListener("toggle", (evento) => {
  const k = evento.target.dataset?.k;
  if (!k) return;
  if (evento.target.open) { app.abiertos.add(k); app.abiertos.delete(`!${k}`); }
  else { app.abiertos.delete(k); app.abiertos.add(`!${k}`); }
}, true);

document.addEventListener("submit", (evento) => {
  if (evento.target.id !== "form-config") return;
  evento.preventDefault();
  const f = evento.target;
  const error = $("#error-config");
  try {
    const cambios = {
      cartera: { capital_usd: leerNumero(f.capital.value), riesgo_por_operacion_pct: leerNumero(f.riesgo.value), tope_por_activo_pct: leerNumero(f.tope.value) },
      operativa: { comision_pct: leerNumero(f.comision.value) },
      alertas: { umbral: Number(f.umbral.value) },
    };
    app.cfg = validarConfig(combinarConfig({ ...app.almacen.estado.config, ...cambios, cartera: { ...app.almacen.estado.config.cartera, ...cambios.cartera }, operativa: { ...app.almacen.estado.config.operativa, ...cambios.operativa } }));
    app.almacen.guardarConfig(cambios);
    error.textContent = "";
    mensaje("Ajustes guardados.");
    recalcular();
  } catch (e) {
    error.textContent = e.message;
  }
});

document.addEventListener("input", (evento) => {
  if (evento.target.closest("#form-calc")) calcular();
});

document.addEventListener("change", async (evento) => {
  if (evento.target.id === "pantalla") {
    const ok = await mantenerPantalla(evento.target.checked);
    if (!ok && evento.target.checked) { evento.target.checked = false; mensaje("El celular no permitió mantener la pantalla encendida.", 3); }
  }
  if (evento.target.id === "archivo" && evento.target.files[0]) {
    try {
      if (!confirm("Esto reemplaza el diario y los ajustes de este celular por los de la copia. ¿Seguir?")) return;
      app.almacen.importar(await evento.target.files[0].text());
      app.cfg = configDe(app.almacen);
      app.precios = null;
      recalcular();
      actualizarCartera({ forzar: true }).then(render);
      mensaje("Copia restaurada.");
    } catch (error) {
      mensaje(error.message, 4);
    } finally {
      evento.target.value = "";
    }
  }
});

window.addEventListener("beforeinstallprompt", (evento) => { evento.preventDefault(); app.instalable = evento; if (app.vista === "mas") renderMas(); });

// --- Arranque -------------------------------------------------------------------------------------------

async function cargarCalendarioMacro() {
  try {
    const respuesta = await fetch("../motor/calendario_macro.json", { cache: "no-cache" });
    if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);
    app.calendario = cargarCalendario(await respuesta.json());
  } catch {
    app.calendario = cargarCalendario(null); // queda el aviso "escudo macro sin datos"
  }
}

async function iniciar() {
  render();
  if ("serviceWorker" in navigator) {
    // Cuando una versión nueva toma el control, se recarga una vez para mostrarla (salvo que haya un formulario abierto).
    const habiaVersion = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener("controllerchange", () => { if (habiaVersion && !$("#dialogo").open) location.reload(); });
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  await cargarCalendarioMacro();
  actualizar();
  setInterval(() => actualizar(), INTERVALO_MS);
  setInterval(pintarEstado, 5000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - app.ultimo > 30000) actualizar(); });
  window.addEventListener("online", () => actualizar({ forzar: true }));
  $("#actualizar").addEventListener("click", () => actualizar({ forzar: true }));
  pintar($("#marcos"), html`${MARCOS_GRAFICO.map(([clave, titulo]) => html`<button type="button" class="chip-boton" data-marco="${clave}" aria-pressed="${clave === app.marco}">${titulo}</button>`)}`);
}

iniciar();
