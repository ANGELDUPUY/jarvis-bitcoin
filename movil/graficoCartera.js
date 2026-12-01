// Gráfico de cómo fluctúa el capital: una línea con color según esté por encima o por debajo del valor inicial.
// Usa Lightweight Charts (cargada en index.html).
import { precio as fmt, numero } from "../motor/formato.js";

const ZONA = "America/Argentina/Buenos_Aires";
const formatoFecha = new Intl.DateTimeFormat("es-AR", { timeZone: ZONA, dateStyle: "short", timeStyle: "short", hour12: false });
const formatoHora = new Intl.DateTimeFormat("es-AR", { timeZone: ZONA, hour: "2-digit", minute: "2-digit", hour12: false });
const formatoDia = new Intl.DateTimeFormat("es-AR", { timeZone: ZONA, day: "2-digit", month: "2-digit" });

function colores() {
  const estilo = getComputedStyle(document.documentElement);
  const v = (n) => estilo.getPropertyValue(n).trim();
  return {
    superficie: v("--superficie"), tinta2: v("--tinta-2"), linea: v("--linea"), sube: v("--vela-sube"), baja: v("--vela-baja"),
    areaSube: v("--area-sube"), areaBaja: v("--area-baja"), transparente: "rgba(0,0,0,0)",
  };
}

export function crearGraficoCartera(contenedor) {
  const LW = window.LightweightCharts;
  if (!LW) return { mostrar() {}, destruir() {} };
  let c = colores();
  let base = 0;
  let largo = 0;
  const opciones = () => ({
    layout: { background: { type: LW.ColorType.Solid, color: c.superficie }, textColor: c.tinta2, fontSize: 11 },
    grid: { vertLines: { color: c.linea }, horzLines: { color: c.linea } },
  });
  const grafico = LW.createChart(contenedor, {
    autoSize: true, ...opciones(),
    rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.15, bottom: 0.15 } },
    timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 2 },
    crosshair: { mode: LW.CrosshairMode.Normal },
    localization: { locale: "es-AR", priceFormatter: (p) => `USD ${numero(p, 0)}`, timeFormatter: (t) => formatoFecha.format(new Date(t * 1000)) },
  });
  const estiloSerie = () => ({
    baseValue: { type: "price", price: base }, lineWidth: 2, priceLineVisible: false, lastValueVisible: true,
    topLineColor: c.sube, topFillColor1: c.areaSube, topFillColor2: c.transparente,
    bottomLineColor: c.baja, bottomFillColor1: c.transparente, bottomFillColor2: c.areaBaja,
    priceFormat: { type: "custom", formatter: (p) => `USD ${fmt(p)}`, minMove: 0.01 },
  });
  const linea = grafico.addSeries(LW.BaselineSeries, estiloSerie());
  const marcadores = LW.createSeriesMarkers(linea, []);

  const medio = window.matchMedia("(prefers-color-scheme: dark)");
  const alCambiarTema = () => { c = colores(); grafico.applyOptions(opciones()); linea.applyOptions(estiloSerie()); };
  medio.addEventListener("change", alCambiarTema);

  return {
    /**
     * puntos: [{ t (ms), valor }]; marcas: [{ t (ms), texto }]. `encuadrar` ajusta el zoom a todos los puntos
     * (al cambiar de serie o de período); al refrescar no se pierde el zoom que hizo la persona.
     */
    mostrar(puntos, marcas, encuadrar, tipoEje) {
      base = puntos.length ? puntos[0].valor : 0;
      linea.applyOptions(estiloSerie());
      linea.setData(puntos.map((p) => ({ time: Math.floor(p.t / 1000), value: p.valor })));
      marcadores.setMarkers(marcas.map((m) => ({ time: Math.floor(m.t / 1000), position: "aboveBar", color: c.tinta2, shape: "circle", text: m.texto })));
      grafico.applyOptions({ timeScale: { tickMarkFormatter: tipoEje === "dias" ? (t) => formatoDia.format(new Date(t * 1000)) : (t, tipo) => (tipo < 3 ? formatoDia.format(new Date(t * 1000)) : formatoHora.format(new Date(t * 1000))) } });
      if (encuadrar || puntos.length !== largo) grafico.timeScale().fitContent();
      largo = puntos.length;
    },
    destruir() { medio.removeEventListener("change", alCambiarTema); grafico.remove(); },
  };
}
