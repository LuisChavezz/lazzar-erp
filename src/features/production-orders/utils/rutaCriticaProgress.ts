import type { RutaCriticaEstado, RutaCriticaEtapa } from "../interfaces/production-order.interface";

/**
 * Etapas de la ruta crítica en orden (las mismas secciones del diálogo). Desde
 * EC-1130 son cuatro: desarrollo de producto ya no es etapa y el backend dejó de
 * mandar su llave en `ruta_critica`.
 */
export const RUTA_CRITICA_ETAPAS: { key: RutaCriticaEtapa; label: string }[] = [
  { key: "telas_avios", label: "Telas y avíos" },
  { key: "trazo", label: "Trazo" },
  { key: "corte", label: "Corte" },
  { key: "produccion", label: "Producción" },
];

export type RutaCritica = Record<RutaCriticaEtapa, RutaCriticaEstado>;

/**
 * Estado de una etapa; una llave que el backend no manda cuenta como
 * `pendiente`. Así un cambio de contrato (EC-1130 quitó `desarrollo`) nunca
 * pinta "undefined" ni deja la etapa actual fija en la llave que falta.
 */
export const rutaCriticaEstado = (
  ruta: Partial<RutaCritica>,
  key: RutaCriticaEtapa
): RutaCriticaEstado => ruta[key] ?? "pendiente";

export interface RutaCriticaProgress {
  /** Etapas en `completo` (0 a 4), las mismas que cuenta `?ordering=ruta_critica`. */
  completed: number;
  total: number;
  /**
   * La primera etapa sin completar en el orden de la ruta, aunque una posterior
   * ya esté en proceso (el backend marca Producción en proceso con solo la
   * fecha de embarque); `undefined` con todas completas.
   */
  current: (typeof RUTA_CRITICA_ETAPAS)[number] | undefined;
}

export const rutaCriticaProgress = (ruta: Partial<RutaCritica>): RutaCriticaProgress => ({
  completed: RUTA_CRITICA_ETAPAS.filter(({ key }) => rutaCriticaEstado(ruta, key) === "completo").length,
  total: RUTA_CRITICA_ETAPAS.length,
  current: RUTA_CRITICA_ETAPAS.find(({ key }) => rutaCriticaEstado(ruta, key) !== "completo"),
});
