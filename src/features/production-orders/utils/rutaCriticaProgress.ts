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

export interface RutaCriticaProgress {
  /** Etapas en `completo` (0 a 4), las mismas que cuenta `?ordering=ruta_critica`. */
  completed: number;
  total: number;
  /** La primera etapa en proceso o, si no hay, la primera sin completar; `undefined` con todas completas. */
  current: (typeof RUTA_CRITICA_ETAPAS)[number] | undefined;
}

export const rutaCriticaProgress = (ruta: RutaCritica): RutaCriticaProgress => ({
  completed: RUTA_CRITICA_ETAPAS.filter(({ key }) => ruta[key] === "completo").length,
  total: RUTA_CRITICA_ETAPAS.length,
  current:
    RUTA_CRITICA_ETAPAS.find(({ key }) => ruta[key] === "en_proceso") ??
    RUTA_CRITICA_ETAPAS.find(({ key }) => ruta[key] !== "completo"),
});
