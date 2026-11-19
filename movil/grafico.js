// Gráfico de velas del celular, con los datos que ya bajó la app (sin servidor). Usa Lightweight Charts.
import { ema } from "../motor/indicadores.js";
import { precio as fmt, numero } from "../motor/formato.js";

export const MARCOS_GRAFICO = [
  ["15m", "15 min"], ["1h", "1 h"], ["gatillo", "4 h"], ["diario", "Diario"], ["semanal", "Semanal"],
];
const VELAS_VISIBLES = 70;
const ZONA = "America/Argentina/Buenos_Aires";

function colores() {
  const estilo = getComputedStyle(document.documentElement);
  const v = (n) => estilo.getPropertyValue(n).trim();
  return {
    superficie: v("--superficie"), tinta: v("--tinta"), tinta2: v("--tinta-2"), tenue: v("--tenue"), linea: v("--linea"),
    sube: v("--vela-sube"), baja: v("--vela-baja"), ema20: v("--ema20"), ema50: v("--ema50"), ema200: v("--ema200"),
    volumen: v("--volumen"), critico: v("--critico"), acento: v("--acento"),
  };
}

const formatoHora = new Intl.DateTimeFormat("es-AR", { timeZone: ZONA, hour: "2-digit", minute: "2-digit", hour12: false });
const formatoFecha = new Intl.DateTimeFormat("es-AR", { timeZone: ZONA, dateStyle: "short", timeStyle: "short", hour12: false });
const formatoDia = new Intl.DateTimeFormat("es-AR", { timeZone: ZONA, dateStyle: "short" });

export function crearGrafico(contenedor, lectura) {
  const LW = window.LightweightCharts;
  if (!LW) {
    lectura.textContent = "No se pudo cargar la librería de gráficos.";
    return { mostrar() {}, niveles() {}, destruir() {} };
  }
  let c = colores();
  let datos = null; // { velas (arrays), marco }
  let lineas = [];
  let niveles = [];

  const opciones = () => ({
    layout: { background: { type: LW.ColorType.Solid, color: c.superficie }, textColor: c.tinta2, fontSize: 11, panes: { separatorColor: c.linea, enableResize: false } },
    grid: { vertLines: { color: c.linea }, horzLines: { color: c.linea } },
  });
  const grafico = LW.createChart(contenedor, {
    autoSize: true, ...opciones(),
    rightPriceScale: { borderVisible: false },
    timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 4 },
    crosshair: { mode: LW.CrosshairMode.Normal },
    localization: { locale: "es-AR", timeFormatter: (t) => (datos?.marco === "diario" || datos?.marco === "semanal" ? formatoDia : formatoFecha).format(new Date(t * 1000)) },
  });
  const sin = { priceLineVisible: false, lastValueVisible: false };
  const formatoPrecio = { type: "custom", formatter: (p) => fmt(p), minMove: 0.01 };
  const estiloVelas = () => ({ upColor: c.superficie, downColor: c.baja, borderUpColor: c.sube, borderDownColor: c.baja, wickUpColor: c.sube, wickDownColor: c.baja });
  const velas = grafico.addSeries(LW.CandlestickSeries, { ...estiloVelas(), ...sin, priceFormat: formatoPrecio });
  const linea = (color, ancho) => grafico.addSeries(LW.LineSeries, { color, lineWidth: ancho, crosshairMarkerVisible: false, priceFormat: formatoPrecio, ...sin });
  const medias = { ema20: linea(c.ema20, 1), ema50: linea(c.ema50, 2), ema200: linea(c.ema200, 3) };
  const volumen = grafico.addSeries(LW.HistogramSeries, { color: c.volumen, priceFormat: { type: "volume" }, ...sin }, 1);
  grafico.panes()[1]?.setHeight(60);

  function leer(v) {
    if (!v) { lectura.textContent = ""; return; }
    const cuando = (datos.marco === "diario" || datos.marco === "semanal" ? formatoDia : formatoFecha).format(new Date(v.time * 1000));
    lectura.textContent = `${cuando} · A ${fmt(v.open)} · M ${fmt(v.high)} · m ${fmt(v.low)} · C ${fmt(v.close)}`;
  }
  grafico.subscribeCrosshairMove((p) => {
    const v = p.time !== undefined ? p.seriesData.get(velas) : null;
    if (v) leer({ ...v, time: p.time });
    else if (datos) { const n = datos.velas.t.length - 1; leer({ time: datos.velas.t[n] / 1000, open: datos.velas.o[n], high: datos.velas.h[n], low: datos.velas.l[n], close: datos.velas.c[n] }); }
  });

  function dibujarNiveles() {
    lineas.forEach((l) => velas.removePriceLine(l));
    lineas = niveles.filter((n) => Number.isFinite(n.precio) && n.precio > 0).map((n) =>
      velas.createPriceLine({ price: n.precio, lineWidth: 1, axisLabelVisible: true, title: n.titulo, color: n.color === "critico" ? c.critico : n.color === "sube" ? c.sube : n.color === "acento" ? c.acento : c.tenue, lineStyle: n.tipo === "stop" ? LW.LineStyle.Dashed : LW.LineStyle.LargeDashed }));
  }

  const medio = window.matchMedia("(prefers-color-scheme: dark)");
  const alCambiarTema = () => {
    c = colores();
    grafico.applyOptions(opciones());
    velas.applyOptions(estiloVelas());
    for (const [k, serie] of Object.entries(medias)) serie.applyOptions({ color: c[k] });
    volumen.applyOptions({ color: c.volumen });
    dibujarNiveles();
  };
  medio.addEventListener("change", alCambiarTema);

  return {
    /** Muestra un marco con sus tres medias y el volumen. */
    mostrar(velasMarco, marco, encuadrar = true) {
      datos = { velas: velasMarco, marco };
      const t = velasMarco.t.map((x) => x / 1000);
      velas.setData(t.map((time, i) => ({ time, open: velasMarco.o[i], high: velasMarco.h[i], low: velasMarco.l[i], close: velasMarco.c[i] })));
      for (const [nombre, periodo] of [["ema20", 20], ["ema50", 50], ["ema200", 200]]) {
        const valores = ema(velasMarco.c, periodo);
        medias[nombre].setData(t.map((time, i) => ({ time, value: valores[i] })).filter((p) => p.value !== null));
      }
      volumen.setData(t.map((time, i) => ({ time, value: velasMarco.v[i] })));
      grafico.applyOptions({ timeScale: { timeVisible: marco !== "diario" && marco !== "semanal", tickMarkFormatter: marco === "diario" || marco === "semanal" ? undefined : (x, tipo) => (tipo < 3 ? null : formatoHora.format(new Date(x * 1000))) } });
      const n = t.length;
      if (encuadrar) grafico.timeScale().setVisibleLogicalRange({ from: n - VELAS_VISIBLES, to: n + 4 }); // al refrescar no se pierde el zoom
      leer({ time: t[n - 1], open: velasMarco.o[n - 1], high: velasMarco.h[n - 1], low: velasMarco.l[n - 1], close: velasMarco.c[n - 1] });
    },
    niveles(lista) { niveles = lista; dibujarNiveles(); },
    destruir() { medio.removeEventListener("change", alCambiarTema); grafico.remove(); },
  };
}

export { numero };
