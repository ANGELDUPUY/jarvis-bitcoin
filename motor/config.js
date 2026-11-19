// Parámetros por defecto del motor. Equivalen a config.toml; la app permite cambiar el capital y los riesgos.

export const CONFIG_DEFECTO = Object.freeze({
  cartera: { capital_usd: 10000, riesgo_por_operacion_pct: 1, tope_por_activo_pct: 25, riesgo_total_maximo_pct: 5 },
  riesgo: { multiplicador_atr_acciones: 2, multiplicador_atr_cripto: 2.5 },
  reglas: {
    puntaje_entrada: 7, puntaje_espera: 5, rr_minimo: 2, volumen_ruptura_minimo: 1.2,
    sobreextension_atr: 3, volatilidad_extrema: 2, horas_escudo_macro: 24,
  },
  operativa: { comision_pct: 0.1, deslizamiento_pct: 0.02 },
  alertas: { umbral: 6, histeresis: 0.3 },
  zona_horaria: "America/Argentina/Buenos_Aires",
});

/** Une lo que cambió la persona con los valores por defecto, sección por sección. */
export function combinarConfig(cambios = {}) {
  const salida = {};
  for (const [seccion, valores] of Object.entries(CONFIG_DEFECTO)) {
    salida[seccion] = typeof valores === "object" ? { ...valores, ...(cambios[seccion] || {}) } : cambios[seccion] ?? valores;
  }
  return salida;
}

export function validarConfig(cfg) {
  const c = cfg.cartera;
  const numerico = (v) => typeof v === "number" && Number.isFinite(v);
  if (!numerico(c.capital_usd) || c.capital_usd <= 0) throw new Error("El capital debe ser mayor que cero.");
  if (!numerico(c.riesgo_por_operacion_pct) || c.riesgo_por_operacion_pct <= 0 || c.riesgo_por_operacion_pct > 5) {
    throw new Error("El riesgo por operación debe estar entre 0 y 5 %.");
  }
  if (!numerico(c.tope_por_activo_pct) || c.tope_por_activo_pct <= 0 || c.tope_por_activo_pct > 100) {
    throw new Error("El tope por activo debe estar entre 0 y 100 %.");
  }
  if (!numerico(c.riesgo_total_maximo_pct) || c.riesgo_total_maximo_pct <= 0 || c.riesgo_total_maximo_pct > 100) {
    throw new Error("El riesgo total máximo debe estar entre 0 y 100 %.");
  }
  const o = cfg.operativa;
  if (!numerico(o.comision_pct) || o.comision_pct < 0 || o.comision_pct > 2 || !numerico(o.deslizamiento_pct) || o.deslizamiento_pct < 0 || o.deslizamiento_pct > 5) {
    throw new Error("Comisión entre 0 y 2 %, deslizamiento entre 0 y 5 %.");
  }
  return cfg;
}
