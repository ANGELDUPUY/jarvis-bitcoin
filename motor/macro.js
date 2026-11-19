// Escudo macro: eventos de alto impacto (CPI, empleo, Fed) desde un archivo local. Port de macro.py.

const NY = "America/New_York";
const formatoNY = new Intl.DateTimeFormat("en-US", {
  timeZone: NY, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
});

/** Diferencia (ms) entre la hora de Nueva York y UTC en un instante dado. */
function desfaseNY(ms) {
  const p = Object.fromEntries(formatoNY.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000 - (ms % 1000);
}

/** Convierte una fecha y hora de Nueva York a milisegundos UTC (respeta el horario de verano). */
export function nyAUtc(fecha, hora) {
  const [a, m, d] = fecha.split("-").map(Number);
  const [hh, mm] = hora.split(":").map(Number);
  const supuesto = Date.UTC(a, m - 1, d, hh, mm);
  let ms = supuesto - desfaseNY(supuesto);
  ms = supuesto - desfaseNY(ms);
  return ms;
}

export function cargarCalendario(crudo) {
  try {
    if (!crudo || !Array.isArray(crudo.eventos)) throw new Error("se esperaba un objeto con una lista de eventos");
    const eventos = crudo.eventos.map((e) => ({ nombre: String(e.nombre), momento: nyAUtc(e.fecha, e.hora_ny) }));
    if (!eventos.length) return { eventos: [], vigenteHasta: null, problemas: ["Escudo macro sin datos: el calendario está vacío."] };
    eventos.sort((a, b) => a.momento - b.momento);
    return { eventos, vigenteHasta: crudo.vigente_hasta || null, problemas: [] };
  } catch (error) {
    return { eventos: [], vigenteHasta: null, problemas: [`Escudo macro sin datos: el calendario no se pudo leer (${error.message}).`] };
  }
}

export const calendarioVacio = () => ({ eventos: [], vigenteHasta: null, problemas: [] });

export function eventosProximos(calendario, ahoraMs, horas) {
  const limite = ahoraMs + horas * 3600000;
  return calendario.eventos
    .filter((e) => e.momento >= ahoraMs && e.momento <= limite)
    .map((e) => ({ nombre: e.nombre, momento: new Date(e.momento).toISOString(), horas_restantes: (e.momento - ahoraMs) / 3600000 }));
}

export function avisosCalendario(calendario, ahoraMs) {
  const avisos = [...calendario.problemas];
  const hoy = new Date(ahoraMs).toISOString().slice(0, 10);
  if (calendario.vigenteHasta && hoy > calendario.vigenteHasta) {
    const [a, m, d] = calendario.vigenteHasta.split("-");
    avisos.push(`El calendario macro está vencido (cubre hasta el ${d}/${m}/${a}): el escudo no está revisando eventos.`);
  }
  return avisos;
}
