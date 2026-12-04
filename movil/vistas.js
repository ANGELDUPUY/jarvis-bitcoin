// Plantillas de las pantallas del celular. Son funciones puras: reciben el estado y devuelven HTML escapado.
import { ACCIONES, VEREDICTOS, chip, nombrePerfil } from "../comunes.js";
import { html, seguro } from "../html.js";
import { icono } from "../iconos.js";
import { numero, precio as p } from "../motor/formato.js";
import { nivelDe } from "./alertas.js";
import { Almacen } from "./almacen.js";
import { mercadoAbierto } from "./precios.js";

const abierto = (estado, clave, porDefecto = false) => seguro((estado.abiertos.has(clave) || (porDefecto && !estado.abiertos.has(`!${clave}`))) ? " open" : "");
const signo = (x, dec = 2) => (x > 0 ? "+" : "") + numero(x, dec);
const clasePnl = (x) => (x > 0 ? "sube" : x < 0 ? "baja" : "");

export function hace(ms, ahora) {
  const s = Math.max(0, Math.round((ahora - ms) / 1000));
  if (s < 60) return `hace ${s} s`;
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
  return `hace ${Math.round(s / 86400)} d`;
}

export const fechaCorta = (ms, zona) => new Intl.DateTimeFormat("es-AR", { timeZone: zona, dateStyle: "short", timeStyle: "short", hour12: false }).format(new Date(ms));

// --- Cabecera -------------------------------------------------------------------------------------------

export function cabecera(estado) {
  const m = estado.mercado?.mercado;
  if (!m) return html`<p class="precio-vacio">${estado.error ? "Sin datos todavía" : "Leyendo el mercado…"}</p>`;
  const cambio = m.cambio_24h_pct;
  return html`<p class="precio"><span class="etiqueta">BTC/USDT</span><strong>${p(m.precio)}</strong>
    <span class="cambio ${clasePnl(cambio)}">${icono(cambio >= 0 ? "arriba" : "abajo")}${signo(cambio)} % en 24 h</span></p>`;
}

// --- Señales --------------------------------------------------------------------------------------------

const TITULO_LADO = { long: "Compra", short: "Venta (short)" };

function plan(estado, s, valida) {
  const pl = s.plan;
  if (!pl) return "";
  const k = `plan:${s.perfil}:${s.lado}`;
  return html`<details data-k="${k}"${abierto(estado, k, valida)}><summary>Plan de referencia</summary>
    <dl class="datos">
      <div><dt>Entrada</dt><dd>${p(pl.entrada)}</dd></div>
      <div><dt>Stop</dt><dd>${p(pl.stop)} <small>(${numero(pl.distancia_stop_pct, 1)} %)</small></dd></div>
      <div><dt>Objetivo 1R</dt><dd>${p(pl.objetivo_1)}</dd></div>
      <div><dt>Objetivo 2R</dt><dd>${p(pl.objetivo_2)}</dd></div>
      <div><dt>Cantidad</dt><dd>${numero(pl.unidades, 6)} BTC</dd></div>
      <div><dt>Arriesgás</dt><dd>${numero(pl.riesgo_pct, 2)} % de la cuenta</dd></div>
    </dl>
    <p class="nota">Con tu capital y tu riesgo por operación. Incluye comisión y deslizamiento estimados.</p>
    ${s.lado === "short" ? html`<p class="nota">Un short requiere futuros o margen: Jarvis no calcula financiación ni liquidación.</p>` : ""}
  </details>`;
}

function tarjetaSenal(estado, s) {
  const l = s.lectura;
  const v = VEREDICTOS[l.veredicto] || VEREDICTOS.SIN_DATOS;
  const umbral = estado.cfg.alertas.umbral;
  const nivel = nivelDe(l.puntaje, l.veredicto, umbral);
  const sinPuntaje = l.puntaje === null || l.puntaje === undefined;
  const ancho = sinPuntaje ? 0 : Math.max(0, Math.min(10, l.puntaje)) * 10;
  const valida = l.veredicto === "ENTRADA_VALIDA";
  const conPlan = s.plan && (valida || l.veredicto === "ESPERAR_CONFIRMACION");
  const kf = `falta:${s.perfil}:${s.lado}`;
  const km = `ok:${s.perfil}:${s.lado}`;
  const kb = `no:${s.perfil}:${s.lado}`;
  const bloqueada = l.veredicto === "NO_OPERAR"; // en ese caso los "motivos" son las razones del bloqueo
  return html`<article class="tarjeta senal ${s.lado}${nivel ? " con-aviso" : ""}">
    <header>
      <h2>${icono(s.lado === "long" ? "arriba" : "abajo")}${TITULO_LADO[s.lado]} · ${nombrePerfil(s.perfil)}</h2>
      ${chip(v)}
    </header>
    <div class="puntaje">
      <p class="cifra"><strong>${sinPuntaje ? "–" : numero(l.puntaje, 1)}</strong><span>/10</span></p>
      <div class="medidor" role="img" aria-label="Puntaje ${sinPuntaje ? "sin datos" : numero(l.puntaje, 1)} de 10; se avisa desde ${umbral}">
        <i style="width:${ancho}%"></i><b style="left:${umbral * 10}%"></b>
      </div>
    </div>
    ${nivel ? html`<p class="nivel n${nivel}">${icono("check")}Aviso de nivel ${nivel} activo</p>` : ""}
    ${l.faltantes?.length ? html`<details data-k="${kf}"${abierto(estado, kf, !valida)}><summary>Qué falta (${l.faltantes.length})</summary>
      <ul class="puntos">${l.faltantes.map((x) => html`<li>${x}</li>`)}</ul></details>` : ""}
    ${l.motivos?.length && bloqueada ? html`<details data-k="${kb}"${abierto(estado, kb, true)}><summary>Por qué no operar (${l.motivos.length})</summary>
      <ul class="puntos critico">${l.motivos.map((x) => html`<li>${x}</li>`)}</ul></details>` : ""}
    ${l.motivos?.length && !bloqueada ? html`<details data-k="${km}"${abierto(estado, km)}><summary>Qué se cumple (${l.motivos.length})</summary>
      <ul class="puntos bien">${l.motivos.map((x) => html`<li>${x}</li>`)}</ul></details>` : ""}
    ${conPlan ? plan(estado, s, valida) : ""}
    ${conPlan && s.lado === "long" ? html`<button class="boton primario" data-accion="registrar" data-perfil="${s.perfil}">Registrar esta compra</button>` : ""}
  </article>`;
}

export function vistaSenales(estado) {
  if (!estado.senales.length) {
    return html`<p class="vacio">${estado.error ? html`No se pudo leer el mercado: ${estado.error}` : "Leyendo el mercado…"}</p>`;
  }
  const avisos = (estado.analisis?.informe.avisos || []).filter((x) => !x.startsWith("Cotización en moneda estable"));
  const macro = estado.analisis?.informe.eventos_macro || [];
  return html`
    ${estado.error ? html`<p class="banda critico">${icono("cruz")}No se pudo actualizar: ${estado.error} Se muestra la última lectura.</p>` : ""}
    ${macro.length ? html`<p class="banda alerta">${icono("reloj")}Evento de alto impacto en ${numero(macro[0].horas_restantes, 0)} h: ${macro[0].nombre}. Las entradas quedan en espera.</p>` : ""}
    ${avisos.map((x) => html`<p class="banda alerta">${icono("reloj")}${x}</p>`)}
    ${estado.senales.map((s) => tarjetaSenal(estado, s))}
    <p class="nota">El puntaje (de 0 a 10) cuenta cuántas reglas técnicas se cumplen; no es una probabilidad de ganar. Avisamos desde ${estado.cfg.alertas.umbral}. Jarvis no opera por vos.</p>`;
}

// --- Diario ---------------------------------------------------------------------------------------------

function tarjetaOperacion(estado, op) {
  const seg = estado.seguimientos[op.id];
  const accion = seg?.accion ? ACCIONES[seg.accion] : null;
  const pnl = seg?.resultado_usd;
  return html`<article class="tarjeta op">
    <header>
      <h2>#${op.id} · ${op.modo === "real" ? "Real" : "Simulada"} · ${nombrePerfil(op.perfil)}</h2>
      ${accion ? chip(accion) : html`<span class="chip neutro">Sin evaluar</span>`}
    </header>
    <dl class="datos">
      <div><dt>Entrada</dt><dd>${p(op.entrada)}</dd></div>
      <div><dt>Precio</dt><dd>${seg ? p(seg.precio) : "–"}</dd></div>
      <div><dt>Resultado</dt><dd class="${clasePnl(pnl)}">${pnl === null || pnl === undefined ? "–" : `${signo(pnl)} USD`}${seg?.ganancia_r != null ? html` <small>(${signo(seg.ganancia_r)} R)</small>` : ""}</dd></div>
      <div><dt>Stop vigente</dt><dd>${p(op.stop_actual)}</dd></div>
      ${seg?.stop_sugerido ? html`<div><dt>Stop sugerido</dt><dd class="acento">${p(seg.stop_sugerido)}</dd></div>` : ""}
      <div><dt>Cantidad</dt><dd>${numero(op.unidades, 6)} BTC</dd></div>
    </dl>
    ${seg?.motivos?.length ? html`<p class="motivo">${seg.motivos[0]}</p>` : ""}
    ${op.modo === "real" ? html`<p class="nota">El stop real se mueve en tu exchange: acá solo queda el registro.</p>` : ""}
    <div class="acciones">
      ${seg?.stop_sugerido ? html`<button class="boton" data-accion="usar-stop" data-id="${op.id}" data-valor="${seg.stop_sugerido}">Usar stop sugerido</button>` : ""}
      <button class="boton" data-accion="subir-stop" data-id="${op.id}">Subir stop</button>
      <button class="boton primario" data-accion="cerrar" data-id="${op.id}" data-precio="${seg?.precio ?? ""}">Cerrar</button>
    </div>
  </article>`;
}

function resumen(estado, modo) {
  const r = estado.almacen.resumen(modo, estado.cfg);
  if (!r.cantidad) return html`<p class="nota">Sin operaciones ${modo === "real" ? "reales" : "simuladas"} cerradas.</p>`;
  return html`<dl class="datos">
    <div><dt>Cerradas</dt><dd>${r.cantidad}</dd></div>
    <div><dt>Ganadoras</dt><dd>${r.ganadoras} (${numero(r.acierto_pct, 0)} %)</dd></div>
    <div><dt>R promedio</dt><dd class="${clasePnl(r.r_promedio)}">${signo(r.r_promedio)}</dd></div>
    <div><dt>Neto estimado</dt><dd class="${clasePnl(r.neto_estimado_usd)}">${signo(r.neto_estimado_usd)} USD</dd></div>
  </dl>`;
}

export function vistaDiario(estado) {
  const abiertas = estado.almacen.abiertas();
  const cerradas = estado.almacen.cerradas().slice(0, 15);
  return html`
    <div class="fila-titulo"><h2>Operaciones abiertas</h2><button class="boton" data-accion="nueva">+ Registrar</button></div>
    ${abiertas.length ? abiertas.map((op) => tarjetaOperacion(estado, op)) : html`<p class="vacio">No tenés operaciones abiertas. Registrá una compra desde Señales o con “+ Registrar”.</p>`}
    <h2>Resultados</h2>
    <section class="tarjeta"><h3>Simuladas</h3>${resumen(estado, "simulada")}<h3>Reales</h3>${resumen(estado, "real")}
      <p class="nota">El neto descuenta una comisión estimada; tu tarifa real puede ser distinta.</p></section>
    ${cerradas.length ? html`<h2>Últimas cerradas</h2>
      <ul class="historial">${cerradas.map((op) => {
        const r = Almacen.resultado(op, estado.cfg);
        return html`<li><span><strong>#${op.id} ${op.modo === "real" ? "Real" : "Simulada"}</strong> · ${p(op.entrada)} → ${p(op.salida)}<small>${fechaCorta(op.fecha_salida, estado.cfg.zona_horaria)}${op.motivo_salida ? ` · ${op.motivo_salida}` : ""}</small></span>
          <span class="${clasePnl(r.bruto_usd)}">${signo(r.bruto_usd)} USD<small>${signo(r.r)} R</small></span></li>`;
      })}</ul>` : ""}`;
}

// --- Cartera --------------------------------------------------------------------------------------------

const usd = (x) => (x === null || x === undefined ? "–" : `USD ${numero(x, 2)}`);
const usdConSigno = (x) => (x === null || x === undefined ? "–" : `${x > 0 ? "+" : x < 0 ? "−" : ""}USD ${numero(Math.abs(x), 2)}`);
const pctConSigno = (x) => (x === null || x === undefined ? "" : `${x > 0 ? "+" : x < 0 ? "−" : ""}${numero(Math.abs(x), 2)} %`);
const iconoPnl = (x) => (x > 0 ? icono("arriba") : x < 0 ? icono("abajo") : icono("plano"));

function lotes(estado, pos) {
  if (!pos.compras.length) return "";
  const k = `lotes:${pos.ticker}`;
  const decimales = pos.tipo === "cripto" ? 8 : 0;
  return html`<details data-k="${k}"${abierto(estado, k)}><summary>Mis compras (${pos.compras.length})</summary>
    <ul class="historial">${pos.compras.map((c) => html`<li>
      <span><strong>${numero(c.cantidad, decimales)} × ${numero(c.precio, 2)}</strong><small>${fechaCorta(c.fecha, estado.cfg.zona_horaria)} · pagaste ${usd(c.total)}${c.total_estimado ? " (sin comisión: lo cargaste sin total)" : ""}</small></span>
      <button type="button" class="boton chico" data-accion="quitar-compra" data-id="${c.id}" aria-label="Quitar la compra de ${pos.ticker}">Quitar</button></li>`)}</ul></details>`;
}

/** Tarjeta de un activo: acciones (CEDEAR) y Bitcoin se ven igual, con su precio de compra, su variación y su resultado. */
function tarjetaPosicion(estado, pos) {
  const cripto = pos.tipo === "cripto";
  const sinCosto = cripto && pos.cantidad_sin_costo > 0;
  return html`<article class="tarjeta pos${cripto ? " btc" : ""}">
    <header>
      <h3>${cripto ? "Bitcoin" : pos.ticker} <small>${cripto ? `${numero(pos.cantidad, 8)} BTC` : `${numero(pos.cantidad, 0)} CEDEAR`}</small></h3>
      <span class="pnl ${clasePnl(pos.pnl)}">${pos.pnl === null ? (cripto ? "Sin precio de compra" : "Sin precio") : html`${iconoPnl(pos.pnl)}${usdConSigno(pos.pnl)} <small>${pctConSigno(pos.pnl_pct)}</small>`}</span>
    </header>
    <dl class="datos">
      <div><dt>Compraste (promedio)</dt><dd>${pos.promedio === null ? "–" : numero(pos.promedio, 2)}</dd></div>
      <div><dt>Precio ahora</dt><dd>${pos.precio === null ? "–" : numero(pos.precio, 2)}</dd></div>
      <div><dt>Valor hoy</dt><dd>${usd(pos.valor)}</dd></div>
      <div><dt>${cripto ? "Invertido (compras con precio)" : "Invertido"}</dt><dd>${pos.costo > 0 ? usd(pos.costo) : "–"}</dd></div>
      <div><dt>${cripto ? "Variación 24 h" : "Hoy"}</dt><dd class="${clasePnl(pos.var_dia_pct)}">${pos.var_dia_pct === null ? "–" : pctConSigno(pos.var_dia_pct)}</dd></div>
      <div><dt>${cripto ? "Peso en la cartera" : "Peso en acciones"}</dt><dd>${(cripto ? pos.peso_total_pct : pos.peso_pct) === null ? "–" : `${numero(cripto ? pos.peso_total_pct : pos.peso_pct, 1)} %`}</dd></div>
    </dl>
    ${sinCosto ? html`<p class="nota">Incluye ${numero(pos.cantidad_sin_costo, 8)} BTC sin precio de compra${pos.precio === null ? "" : ` (valen ${usd(pos.cantidad_sin_costo * pos.precio)})`}: cuentan en el valor, pero no en el resultado. Para sumarlos al resultado, cargá su precio con «+ Compra» (ticker BTC).</p>` : ""}
    ${lotes(estado, pos)}
  </article>`;
}

const carteraVacia = (c) => !c.compras.length && !(c.efectivo.usd || c.efectivo.ars || c.efectivo.usdt || c.efectivo.btc);

const BOTONES_CARTERA = html`<div class="acciones">
    <button class="boton primario" data-accion="compra-nueva">+ Compra</button>
    <button class="boton" data-accion="efectivo">Saldos</button>
    <button class="boton" data-accion="importar-texto">Pegar mi cartera</button></div>`;

/** La cartera está vacía: el gráfico de evolución y el resto no se muestran. */
export const carteraSinDatos = (estado) => carteraVacia(estado.almacen.estado.cartera);

/** Parte de arriba de la pestaña Cartera: avisos, resumen y botones. */
export function carteraArriba(estado, ahoraMs) {
  if (carteraSinDatos(estado)) {
    return html`<section class="tarjeta"><h2>Tu cartera</h2>
      <p>Cargá tus acciones (CEDEAR en dólares), tu Bitcoin y tus saldos, y Jarvis te muestra cómo van, con el precio de mercado actualizado solo.</p>
      ${BOTONES_CARTERA}
      <p class="nota">Lo más rápido es «Pegar mi cartera»: una línea por compra, por ejemplo <strong>SPY 100 13,02 1309,88</strong> (ticker, cantidad, precio unitario y, si querés, lo que pagaste en total con comisión). Para Bitcoin: <strong>BTC 0,0179 55896,33 1000</strong>.</p></section>`;
  }
  const v = estado.valuacion;
  const guardados = estado.precios;
  const abierta = mercadoAbierto(ahoraMs);
  const edad = guardados?.momento_acciones ? hace(guardados.momento_acciones, ahoraMs) : null;
  const a = v.acciones;
  const b = v.bitcoin;
  const hayAcciones = v.posiciones.length > 0;
  return html`
    ${estado.errorCartera ? html`<p class="banda critico">${icono("cruz")}<span>No se pudo actualizar: ${estado.errorCartera}${edad ? ` Se muestran los precios de ${edad}.` : ""}</span></p>` : ""}
    ${estado.avisoCartera ? html`<p class="banda alerta">${icono("reloj")}<span>${estado.avisoCartera}</span></p>` : ""}
    ${v.faltan.length ? html`<p class="banda alerta">${icono("reloj")}<span>Todavía falta: ${v.faltan.join(", ")}. El total no los incluye.</span></p>` : ""}
    <section class="tarjeta resumen" aria-label="Resumen de la cartera">
      <p class="etiqueta">Tu cartera, estimada en dólares</p>
      <p class="total">${usd(v.total_usd)}</p>
      ${hayAcciones ? html`<h3>Acciones</h3>
      <dl class="datos">
        <div><dt>Valen</dt><dd>${usd(a.valor)}</dd></div>
        <div><dt>Invertido</dt><dd>${usd(a.costo)}</dd></div>
        <div><dt>Resultado</dt><dd class="${clasePnl(a.pnl)}">${iconoPnl(a.pnl)}${usdConSigno(a.pnl)} <small>${pctConSigno(a.pnl_pct)}</small></dd></div>
        <div><dt>Hoy</dt><dd class="${clasePnl(a.dia_usd)}">${a.dia_pct === null ? "–" : html`${usdConSigno(a.dia_usd)} <small>${pctConSigno(a.dia_pct)}</small>`}</dd></div>
      </dl>` : ""}
      ${b ? html`<h3>Bitcoin</h3>
      <dl class="datos">
        <div><dt>Vale</dt><dd>${usd(b.valor)}</dd></div>
        <div><dt>Invertido (con precio)</dt><dd>${b.costo > 0 ? usd(b.costo) : "–"}</dd></div>
        <div><dt>Resultado</dt><dd class="${clasePnl(b.pnl)}">${b.pnl === null ? "–" : html`${iconoPnl(b.pnl)}${usdConSigno(b.pnl)} <small>${pctConSigno(b.pnl_pct)}</small>`}</dd></div>
        <div><dt>Variación 24 h</dt><dd class="${clasePnl(b.pnl_dia)}">${b.var_dia_pct === null ? "–" : html`${usdConSigno(b.pnl_dia)} <small>${pctConSigno(b.var_dia_pct)}</small>`}</dd></div>
      </dl>` : ""}
      <p class="nota">${edad ? `Acciones: precios ${edad}. ` : ""}Bolsa argentina ${abierta ? "abierta" : "cerrada"} (horario habitual, sin feriados). Se actualiza sola con la app abierta: acciones cada ${abierta ? 5 : 30} minutos y Bitcoin cada minuto.</p>
    </section>
    ${BOTONES_CARTERA}`;
}

/** Torta del reparto: cada porción es un círculo con un trazo del largo de su porcentaje (la circunferencia mide 100). */
function torta(distribucion, total) {
  let acumulado = 0;
  const porciones = distribucion.map((d) => {
    const trazo = html`<circle class="d-${d.clave}" r="15.9155" cx="21" cy="21" fill="none" stroke-width="7" stroke-dasharray="${Math.max(d.pct - 0.4, 0.1)} ${100 - Math.max(d.pct - 0.4, 0.1)}" stroke-dashoffset="${25 - acumulado}"/>`;
    acumulado += d.pct;
    return trazo;
  });
  return html`<svg class="torta" viewBox="0 0 42 42" role="img" aria-label="Reparto: ${distribucion.map((d) => `${d.etiqueta} ${numero(d.pct, 0)} %`).join(", ")}">
    <circle r="15.9155" cx="21" cy="21" fill="none" stroke="var(--hundido)" stroke-width="7"/>${porciones}
    <text x="21" y="20.2" text-anchor="middle" class="torta-chico">Total</text><text x="21" y="25.6" text-anchor="middle" class="torta-grande">${numero(total, 0)}</text></svg>`;
}

/**
 * Cómo va cada activo, acciones y Bitcoin juntos: una barra con lo que ganó o perdió contra tu compra y, debajo del
 * porcentaje, cuánto se movió hoy (24 h en Bitcoin). Un activo sin precio de compra muestra solo su variación.
 */
function resumenPorActivo(v) {
  const activos = [...v.posiciones, ...(v.bitcoin ? [v.bitcoin] : [])].filter((p) => p.valor !== null);
  if (!activos.length) return "";
  const escala = Math.max(1, ...activos.map((p) => Math.abs(p.pnl_pct ?? 0)));
  return html`<section class="tarjeta"><h2>Cómo va cada activo</h2>
    <p class="nota">La barra es lo que ganó o perdió contra lo que pagaste. Abajo, cómo se movió hoy (en Bitcoin, las últimas 24 h).</p>
    <ul class="barras" role="list">${activos.map((p) => html`<li>
      <span class="barras-t">${p.ticker}</span>
      <span class="barras-pista" role="img" aria-label="${p.ticker}: ${p.pnl_pct === null ? "sin precio de compra" : pctConSigno(p.pnl_pct)}">${p.pnl_pct === null ? "" : html`<i class="${p.pnl_pct < 0 ? "baja" : "sube"}" style="width:${Math.min(Math.abs(p.pnl_pct) / escala, 1) * 50}%"></i>`}</span>
      <strong class="${clasePnl(p.pnl_pct)}">${p.pnl_pct === null ? "–" : pctConSigno(p.pnl_pct)}<small class="${clasePnl(p.var_dia_pct)}">${p.var_dia_pct === null ? "" : `${p.tipo === "cripto" ? "24 h" : "hoy"} ${pctConSigno(p.var_dia_pct)}`}</small></strong></li>`)}</ul></section>`;
}

/** Parte de abajo de la pestaña Cartera: activos, gráficos, saldos y simulador. */
export function carteraAbajo(estado) {
  if (carteraSinDatos(estado)) return html``;
  const v = estado.valuacion;
  const e = estado.almacen.estado.cartera.efectivo;
  return html`
    ${resumenPorActivo(v)}
    ${v.posiciones.map((pos) => tarjetaPosicion(estado, pos))}
    ${v.bitcoin ? tarjetaPosicion(estado, v.bitcoin) : ""}
    <section class="tarjeta"><h2>Saldos</h2>
      <ul class="historial">
        <li><span>Dólares para acciones</span><span>${usd(e.usd)}</span></li>
        <li><span>Pesos<small>${v.efectivo.mep_venta ? `a dólar MEP ${numero(v.efectivo.mep_venta, 2)}` : "falta el dólar MEP"}</small></span><span>$ ${numero(e.ars, 2)}<small>${v.efectivo.ars_en_usd === null ? "" : `≈ ${usd(v.efectivo.ars_en_usd)}`}</small></span></li>
        <li><span>USDT<small>se cuenta 1 USDT = 1 USD</small></span><span>${numero(e.usdt, 2)}</span></li>
      </ul>
    </section>
    ${v.distribucion.length ? html`<section class="tarjeta"><h2>Cómo está repartida</h2>
      <div class="reparto-fila">${torta(v.distribucion, v.total_usd)}
        <ul class="leyenda">${v.distribucion.map((d) => html`<li><i class="r-${d.clave}"></i><span>${d.etiqueta}</span><strong>${numero(d.pct, 1)} %</strong></li>`)}</ul></div></section>` : ""}
    <section class="tarjeta"><h2>¿Y si compro?</h2>
      <p class="nota">Calculá cómo quedaría el reparto si usaras parte de tus dólares para comprar algo. Es solo un cálculo: no guarda nada ni es una recomendación.</p>
      <button class="boton" data-accion="simular">Simular una compra</button></section>
    <p class="nota">Los precios de las acciones vienen de data912 (CEDEAR en dólares MEP, ticker terminado en D) y el dólar MEP de dolarapi; el precio de Bitcoin, de Binance. Son servicios gratuitos que pueden fallar o demorarse. «Valor hoy» usa el último precio operado: al vender vas a pagar comisión y diferencia de precio. Es un seguimiento informativo, no una recomendación de inversión.</p>`;
}

/** Resultado del simulador: cómo cambia el reparto si se hiciera la compra. */
export function resultadoSimulacion(s) {
  const fila = (nombre, antes, despues, formato) => html`<tr><th scope="row">${nombre}</th><td>${formato(antes)}</td><td>${formato(despues)}</td></tr>`;
  const pct = (x) => (x === undefined || x === null ? "–" : `${numero(x, 1)} %`);
  const parte = (v, clave) => v.distribucion.find((d) => d.clave === clave)?.pct ?? 0;
  const nueva = s.despues.posiciones.find((p) => p.ticker === s.compra.ticker);
  const aviso = s.excede_saldo
    ? html`<p class="banda alerta">${icono("reloj")}<span>Pedís ${numero(s.compra.cantidad, 0)} ${s.compra.ticker} (${usd(s.costo)}) y tu saldo en dólares es ${usd(s.antes.efectivo.usd)}: te faltarían ${usd(s.falta)}.${s.simulada ? ` Abajo se calcula lo que sí alcanza: ${numero(s.simulada.cantidad, 0)}.` : " No alcanza ni para una unidad."}</span></p>`
    : "";
  if (!s.simulada) return aviso;
  return html`
    ${aviso}
    <p><strong>${numero(s.simulada.cantidad, 0)} ${s.compra.ticker}</strong> a ${numero(s.compra.precio, 2)} = ${usd(s.simulada.total)}${s.precio_de_mercado ? "" : " (sin precio de mercado: se valúa al precio que escribiste)"}</p>
    <div class="desplazable"><table class="comparar"><thead><tr><th></th><th>Antes</th><th>Después</th></tr></thead><tbody>
      ${fila("Dólares para acciones", s.antes.efectivo.usd, s.despues.efectivo.usd, usd)}
      ${fila("Valor en acciones", s.antes.acciones.valor, s.despues.acciones.valor, usd)}
      ${fila("Acciones sobre el total", parte(s.antes, "acciones"), parte(s.despues, "acciones"), pct)}
      ${fila("Dólares sobre el total", parte(s.antes, "usd"), parte(s.despues, "usd"), pct)}
      ${nueva ? fila(`${s.compra.ticker} sobre el total`, s.antes.posiciones.find((p) => p.ticker === s.compra.ticker)?.peso_total_pct ?? 0, nueva.peso_total_pct, pct) : ""}
      ${fila("Mayor posición (de las acciones)", Math.max(0, ...s.antes.posiciones.map((p) => p.peso_pct ?? 0)), Math.max(0, ...s.despues.posiciones.map((p) => p.peso_pct ?? 0)), pct)}
      ${fila("Total de la cartera", s.antes.total_usd, s.despues.total_usd, usd)}
    </tbody></table></div>
    <p class="nota">Si el precio que escribiste difiere del de mercado, el total cambia por esa diferencia.</p>`;
}

// --- Más ------------------------------------------------------------------------------------------------

export function vistaMas(estado, extra) {
  const c = estado.cfg;
  const h = estado.almacen.estado.alertas.historial || [];
  const permisos = { granted: "Activadas", denied: "Bloqueadas en el navegador", default: "Sin activar", "no-disponible": "No disponibles en este navegador" }[extra.permiso];
  return html`
    <section class="tarjeta"><h2>Avisos en este celular</h2>
      <p>Notificaciones: <strong>${permisos}</strong></p>
      <div class="acciones">
        ${extra.permiso === "default" ? html`<button class="boton primario" data-accion="permiso">Activar notificaciones</button>` : ""}
      </div>
      <p class="nota">Probar cómo suena y vibra cada nivel:</p>
      <div class="acciones">
        <button class="boton" data-accion="probar-aviso" data-prioridad="3">6–7</button>
        <button class="boton" data-accion="probar-aviso" data-prioridad="4">8</button>
        <button class="boton" data-accion="probar-aviso" data-prioridad="5">9–10</button>
      </div>
      ${extra.permiso === "denied" ? html`<p class="nota">Habilitalas en Ajustes del celular → Apps → Jarvis → Notificaciones.</p>` : ""}
      ${extra.pantallaDisponible ? html`<label class="interruptor"><input type="checkbox" id="pantalla" ${extra.pantalla ? seguro("checked") : ""}> Mantener la pantalla encendida</label>` : ""}
      <p class="nota"><strong>Importante:</strong> Jarvis vigila solo mientras la app está abierta (el celular puede dejarla en pausa al apagar la pantalla). Con la app cerrada no hay avisos. Para vigilar durante horas, dejala abierta y con la pantalla encendida, preferentemente cargando.</p>
    </section>

    <section class="tarjeta"><h2>Tu cuenta y tus límites</h2>
      <form id="form-config" class="formulario" novalidate>
        <label>Capital (USD)<input name="capital" inputmode="decimal" value="${c.cartera.capital_usd}"></label>
        <label>Riesgo por operación (%)<input name="riesgo" inputmode="decimal" value="${c.cartera.riesgo_por_operacion_pct}"></label>
        <label>Tope por activo (%)<input name="tope" inputmode="decimal" value="${c.cartera.tope_por_activo_pct}"></label>
        <label>Comisión estimada (%)<input name="comision" inputmode="decimal" value="${c.operativa.comision_pct}"></label>
        <label>Avisar desde el puntaje
          <select name="umbral">${[6, 7, 8, 9, 10].map((n) => html`<option value="${n}"${c.alertas.umbral === n ? seguro(" selected") : ""}>${n} de 10${n === 6 ? " (más avisos)" : n === 10 ? " (solo lo mejor)" : ""}</option>`)}</select></label>
        <p class="error" id="error-config" role="alert"></p>
        <button class="boton primario" type="submit">Guardar</button>
      </form>
    </section>

    <section class="tarjeta"><h2>Calculadora de posición</h2>
      <form id="form-calc" class="formulario" novalidate>
        <label>Precio de entrada<input name="entrada" inputmode="decimal" value="${estado.mercado ? Math.round(estado.mercado.mercado.precio) : ""}"></label>
        <label>Stop (debajo de la entrada)<input name="stop" inputmode="decimal" value="${estado.analisis?.perfiles.swing.plan ? Math.round(estado.analisis.perfiles.swing.plan.stop) : ""}"></label>
      </form>
      <div id="resultado-calc" aria-live="polite"></div>
    </section>

    <section class="tarjeta"><h2>Últimos avisos</h2>
      ${h.length ? html`<ul class="historial">${h.slice(0, 10).map((x) => html`<li><span>${x.titulo}<small>${fechaCorta(Date.parse(x.momento), c.zona_horaria)}</small></span><span class="chip neutro">P${x.prioridad}</span></li>`)}</ul>` : html`<p class="nota">Todavía no hubo avisos.</p>`}
    </section>

    <section class="tarjeta"><h2>Copia de seguridad</h2>
      <p class="nota">Tu diario, tu cartera y tus ajustes viven solo en este celular. Si borrás los datos del navegador o cambiás de teléfono, se pierden: guardá una copia de vez en cuando.</p>
      <p class="nota">${extra.persistente ? "Los datos se están guardando en este celular." : html`<strong class="baja">Este navegador no permite guardar datos: no se va a recordar nada al cerrar.</strong>`}</p>
      <div class="acciones"><button class="boton" data-accion="exportar">Guardar copia</button><button class="boton" data-accion="importar">Restaurar copia</button></div>
      <input type="file" id="archivo" accept="application/json,.json" hidden>
    </section>

    ${extra.instalable ? html`<section class="tarjeta"><h2>Instalar</h2><button class="boton primario" data-accion="instalar">Agregar Jarvis a la pantalla de inicio</button></section>` : ""}

    <section class="tarjeta"><h2>Acerca de</h2>
      <p class="nota">Jarvis Bitcoin es un copiloto de análisis técnico. No ejecuta órdenes ni es una recomendación de inversión. Los datos vienen directo de la API pública de Binance, sin servidores intermedios y sin costo.</p>
      <p class="nota">Gráficos: TradingView Lightweight Charts™, Copyright © 2026 TradingView, Inc. (<a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer">tradingview.com</a>).</p>
    </section>`;
}

export function resultadoCalculadora(pl) {
  if (!pl) return html`<p class="nota">Poné un stop por debajo del precio de entrada.</p>`;
  return html`<dl class="datos">
    <div><dt>Cantidad</dt><dd>${numero(pl.unidades, 6)} BTC</dd></div>
    <div><dt>Posición</dt><dd>${p(pl.exposicion_usdt)} USD <small>(${numero(pl.exposicion_pct, 1)} %)</small></dd></div>
    <div><dt>Arriesgás</dt><dd>${p(pl.riesgo_con_costos)} USD <small>(${numero(pl.riesgo_pct, 2)} %)</small></dd></div>
    <div><dt>Objetivo 1R</dt><dd>${p(pl.objetivo_1)}</dd></div>
    <div><dt>Objetivo 2R</dt><dd>${p(pl.objetivo_2)}</dd></div>
    <div><dt>Punto de equilibrio</dt><dd>${p(pl.equilibrio)}</dd></div>
  </dl>`;
}
