// Jarvis Bitcoin en el celular: todo se calcula en el propio teléfono, sin servidor propio.
import { html, pintar, seguro } from "../html.js";
import { combinarConfig, validarConfig } from "../motor/config.js";
import { analizarBTC } from "../motor/analisis.js";
import { calendarioVacio, cargarCalendario } from "../motor/macro.js";
import { precio as fmt } from "../motor/formato.js";
import { planOperativo } from "../motor/riesgo.js";
import { olvidarCandidatas, procesarCiclo, procesarFalla } from "./alertas.js";
import { Almacen, ErrorDiario } from "./almacen.js";
import { desbloquearAudio, emitir, mantenerPantalla, pantallaEncendida, pantallaEncendidaDisponible, pedirPermiso, permisoNotificaciones } from "./avisos.js";
import { refrescarMercado } from "./datos.js";
import { leerNumero } from "./entrada.js";
import { crearGrafico, MARCOS_GRAFICO } from "./grafico.js";
import { seguirOperacion } from "./seguimiento.js";
import { cabecera, hace, resultadoCalculadora, vistaDiario, vistaMas, vistaSenales } from "./vistas.js";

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
};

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

async function actualizar() {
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
  } finally {
    app.cargando = false;
    render();
  }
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
  for (const v of ["senales", "grafico", "diario", "mas"]) {
    $(`#v-${v}`).hidden = v !== nombre;
    const boton = document.querySelector(`[data-vista="${v}"]`);
    if (v === nombre) boton.setAttribute("aria-current", "page"); else boton.removeAttribute("aria-current");
  }
  if (nombre === "grafico") {
    app.grafico ??= crearGrafico($("#grafico"), $("#lectura-grafico"));
    actualizarGrafico(true);
  }
  if (nombre === "mas") renderMas();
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
      recalcular();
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
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  await cargarCalendarioMacro();
  actualizar();
  setInterval(actualizar, INTERVALO_MS);
  setInterval(pintarEstado, 5000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - app.ultimo > 30000) actualizar(); });
  window.addEventListener("online", actualizar);
  $("#actualizar").addEventListener("click", actualizar);
  pintar($("#marcos"), html`${MARCOS_GRAFICO.map(([clave, titulo]) => html`<button type="button" class="chip-boton" data-marco="${clave}" aria-pressed="${clave === app.marco}">${titulo}</button>`)}`);
}

iniciar();
