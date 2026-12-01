// Diario de operaciones y ajustes, guardados en el propio celular (localStorage).
// Todo queda en este navegador: se puede exportar una copia a un archivo y volver a importarla.
import { estadoInicial } from "./alertas.js";
import { carteraVacia, crearCompra, sanearCartera } from "./cartera.js";
import { agregarEvento, agregarInstantanea, sanearEventos, sanearHistorial } from "./historial.js";

const CLAVE = "jarvis-movil-v1";
const VERSION = 1;
export const MODOS = ["simulada", "real"];
export const PERFILES = ["swing", "intradia"];

export class ErrorDiario extends Error {}

const finito = (x) => typeof x === "number" && Number.isFinite(x);

export class Almacen {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
    this.persistente = true;
    this.estado = this._cargar();
  }

  _vacio() {
    return { version: VERSION, siguiente_id: 1, operaciones: [], config: {}, alertas: estadoInicial(), ntfy_tema: "", cartera: carteraVacia(), precios: null, historial_cartera: [], eventos_cartera: [] };
  }

  _cargar() {
    try {
      const crudo = this.storage?.getItem(CLAVE);
      if (!crudo) return this._vacio();
      const datos = JSON.parse(crudo);
      if (!datos || !Array.isArray(datos.operaciones)) throw new Error("formato");
      return {
        ...this._vacio(), ...datos, cartera: sanearCartera(datos.cartera),
        historial_cartera: sanearHistorial(datos.historial_cartera), eventos_cartera: sanearEventos(datos.eventos_cartera),
      };
    } catch {
      return this._vacio();
    }
  }

  guardar() {
    try {
      this.storage.setItem(CLAVE, JSON.stringify(this.estado));
      this.persistente = true;
    } catch {
      this.persistente = false; // navegación privada o sin espacio: sigue funcionando, pero no se recuerda
    }
  }

  // --- Operaciones -------------------------------------------------------------------------

  abiertas() {
    return this.estado.operaciones.filter((o) => o.fecha_salida === null);
  }

  cerradas() {
    return this.estado.operaciones.filter((o) => o.fecha_salida !== null).sort((a, b) => b.fecha_salida - a.fecha_salida);
  }

  operacion(id) {
    const op = this.estado.operaciones.find((o) => o.id === id);
    if (!op) throw new ErrorDiario(`No existe la operación ${id}.`);
    return op;
  }

  abrirOperacion({ modo, perfil, entrada, stop, unidades, nota = "", fechaMs }, ahoraMs, cfg) {
    if (!MODOS.includes(modo)) throw new ErrorDiario("El tipo debe ser simulada o real.");
    if (!PERFILES.includes(perfil)) throw new ErrorDiario("El perfil debe ser swing o intradía.");
    if (![entrada, stop, unidades].every(finito) || entrada <= 0 || unidades <= 0) throw new ErrorDiario("El precio de entrada y las unidades deben ser mayores que cero.");
    if (!(stop > 0 && stop < entrada)) throw new ErrorDiario("El stop debe ser mayor que cero y estar por debajo del precio de entrada.");
    if (!finito(entrada * unidades) || !finito((entrada - stop) * unidades)) throw new ErrorDiario("El tamaño de la operación es demasiado grande.");
    const fecha = fechaMs ?? ahoraMs;
    if (!finito(fecha) || fecha > ahoraMs + 60000) throw new ErrorDiario("La fecha de entrada no puede estar en el futuro.");
    if (this.abiertas().some((o) => o.perfil === perfil && o.modo === modo)) {
      throw new ErrorDiario(`Ya hay una operación ${modo} abierta en el perfil ${perfil === "swing" ? "swing" : "intradía"}.`);
    }
    const op = {
      id: this.estado.siguiente_id++, modo, perfil, fecha_entrada: fecha, entrada, stop_inicial: stop, stop_actual: stop, unidades,
      nota: String(nota).trim().slice(0, 500), fecha_salida: null, salida: null, motivo_salida: "",
    };
    this.estado.operaciones.push(op);
    this.guardar();
    return { operacion: op, advertencias: this.advertencias(op, cfg) };
  }

  advertencias(op, cfg) {
    const avisos = [];
    const capital = cfg.cartera.capital_usd;
    const riesgoPct = (((op.entrada - op.stop_inicial) * op.unidades) / capital) * 100;
    if (riesgoPct > cfg.cartera.riesgo_por_operacion_pct * 1.05) {
      avisos.push(`Esta operación arriesga ${riesgoPct.toFixed(1)} % de la cuenta; tu límite por operación es ${cfg.cartera.riesgo_por_operacion_pct.toFixed(1)} %.`);
    }
    const costoPct = ((op.entrada * op.unidades) / capital) * 100;
    if (costoPct > cfg.cartera.tope_por_activo_pct * 1.05) {
      avisos.push(`La posición ocupa ${costoPct.toFixed(1)} % de la cuenta; tu tope por activo es ${cfg.cartera.tope_por_activo_pct.toFixed(1)} %.`);
    }
    return avisos;
  }

  moverStop(id, stop) {
    const op = this.operacion(id);
    if (op.fecha_salida !== null) throw new ErrorDiario("Esa operación ya está cerrada.");
    if (!finito(stop) || stop <= 0) throw new ErrorDiario("El stop debe ser mayor que cero.");
    if (stop < op.stop_actual) throw new ErrorDiario("El stop solo puede subir: bajarlo agranda la pérdida posible.");
    op.stop_actual = stop;
    this.guardar();
    return op;
  }

  cerrarOperacion(id, salida, motivo, ahoraMs) {
    const op = this.operacion(id);
    if (op.fecha_salida !== null) throw new ErrorDiario("Esa operación ya está cerrada.");
    if (!finito(salida) || salida <= 0) throw new ErrorDiario("El precio de salida debe ser mayor que cero.");
    if (!finito((salida - op.entrada) * op.unidades)) throw new ErrorDiario("El resultado de la operación es demasiado grande.");
    Object.assign(op, { salida, fecha_salida: ahoraMs, motivo_salida: String(motivo || "").trim().slice(0, 200) });
    this.guardar();
    return op;
  }

  borrarOperacion(id) {
    this.operacion(id);
    this.estado.operaciones = this.estado.operaciones.filter((o) => o.id !== id);
    this.guardar();
  }

  // --- Cartera de acciones y efectivo ----------------------------------------------------------

  agregarCompra(datos, ahoraMs) {
    const c = this.estado.cartera;
    const compra = crearCompra(datos, ahoraMs, c.siguiente_id);
    c.siguiente_id += 1;
    c.compras.push(compra);
    this.guardar();
    return compra;
  }

  quitarCompra(id) {
    const c = this.estado.cartera;
    if (!c.compras.some((x) => x.id === id)) throw new ErrorDiario(`No existe la compra ${id}.`);
    c.compras = c.compras.filter((x) => x.id !== id);
    this.guardar();
  }

  /** Cambia los saldos indicados ({ usd, ars, usdt, btc }); los que no se mencionan quedan como estaban. */
  fijarEfectivo(cambios) {
    const e = this.estado.cartera.efectivo;
    const nuevo = { ...e };
    for (const [moneda, valor] of Object.entries(cambios)) {
      if (!(moneda in e)) continue;
      if (!finito(valor) || valor < 0) throw new ErrorDiario("Los saldos deben ser números iguales o mayores que cero.");
      nuevo[moneda] = valor;
    }
    this.estado.cartera.efectivo = nuevo;
    this.guardar();
  }

  /** Reemplaza toda la cartera (la usa la importación desde texto, así importar dos veces no duplica nada). */
  reemplazarCartera(compras, efectivo, ahoraMs) {
    const nueva = carteraVacia();
    for (const datos of compras) nueva.compras.push(crearCompra(datos, ahoraMs, nueva.siguiente_id++));
    nueva.efectivo = { ...nueva.efectivo, ...efectivo };
    this.estado.cartera = sanearCartera(nueva, { estricto: true });
    this.guardar();
  }

  /** Guarda una foto del valor de la cartera (como máximo una cada 5 minutos, salvo `forzar`). */
  registrarInstantanea(foto, ahoraMs, opciones) {
    const nueva = agregarInstantanea(this.estado.historial_cartera, foto, ahoraMs, opciones);
    if (nueva === this.estado.historial_cartera) return false;
    this.estado.historial_cartera = nueva;
    this.guardar();
    return true;
  }

  /** Deja una marca en el gráfico («agregaste una compra») para no confundir un salto de carga con una ganancia. */
  registrarEvento(texto, ahoraMs) {
    this.estado.eventos_cartera = agregarEvento(this.estado.eventos_cartera, texto, ahoraMs);
    this.guardar();
  }

  /** Últimos precios de la cartera, para mostrarlos enseguida al abrir y cuando no hay conexión. */
  guardarPrecios(precios) {
    this.estado.precios = precios;
    this.guardar();
  }

  // --- Resultados ----------------------------------------------------------------------------

  static resultado(op, cfg) {
    if (op.salida === null) return null;
    const bruto = (op.salida - op.entrada) * op.unidades;
    const comision = cfg.operativa.comision_pct / 100;
    const costos = (op.entrada + op.salida) * op.unidades * comision; // estimación: la tarifa real no se conoce
    return { bruto_usd: bruto, neto_estimado_usd: bruto - costos, r: (op.salida - op.entrada) / (op.entrada - op.stop_inicial) };
  }

  resumen(modo, cfg) {
    const cerradas = this.cerradas().filter((o) => o.modo === modo);
    if (!cerradas.length) return { cantidad: 0, ganadoras: 0, acierto_pct: null, r_promedio: null, bruto_usd: 0, neto_estimado_usd: 0 };
    const r = cerradas.map((o) => Almacen.resultado(o, cfg));
    const ganadoras = r.filter((x) => x.bruto_usd > 0).length;
    return {
      cantidad: cerradas.length, ganadoras, acierto_pct: (ganadoras / cerradas.length) * 100,
      r_promedio: r.reduce((s, x) => s + x.r, 0) / r.length,
      bruto_usd: r.reduce((s, x) => s + x.bruto_usd, 0), neto_estimado_usd: r.reduce((s, x) => s + x.neto_estimado_usd, 0),
    };
  }

  riesgoAbiertoUsd() {
    return this.abiertas().reduce((s, o) => s + Math.max(o.entrada - o.stop_actual, 0) * o.unidades, 0);
  }

  // --- Ajustes y copia -----------------------------------------------------------------------

  guardarConfig(cambios) {
    this.estado.config = { ...this.estado.config, ...cambios };
    this.guardar();
  }

  exportar() {
    return JSON.stringify({ ...this.estado, exportado: new Date().toISOString(), app: "jarvis-movil" }, null, 2);
  }

  importar(texto) {
    let datos;
    try {
      datos = JSON.parse(texto);
    } catch {
      throw new ErrorDiario("El archivo no es una copia válida de Jarvis.");
    }
    if (!datos || datos.app !== "jarvis-movil" || !Array.isArray(datos.operaciones)) throw new ErrorDiario("El archivo no es una copia válida de Jarvis.");
    for (const o of datos.operaciones) {
      if (![o.id, o.entrada, o.stop_inicial, o.stop_actual, o.unidades, o.fecha_entrada].every(finito) || !MODOS.includes(o.modo)) {
        throw new ErrorDiario("La copia tiene operaciones con datos inválidos; no se importó nada.");
      }
    }
    let cartera;
    try {
      cartera = sanearCartera(datos.cartera, { estricto: true });
    } catch (error) {
      throw new ErrorDiario(error.message);
    }
    const ids = datos.operaciones.map((o) => o.id);
    this.estado = {
      ...this._vacio(), ...datos, cartera, precios: null,
      historial_cartera: sanearHistorial(datos.historial_cartera), eventos_cartera: sanearEventos(datos.eventos_cartera),
      siguiente_id: Math.max(datos.siguiente_id || 1, (ids.length ? Math.max(...ids) : 0) + 1),
    };
    this.guardar();
  }
}
