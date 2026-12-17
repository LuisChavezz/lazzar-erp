import type { ProductionOrderCriticalPath } from "../interfaces/production-order-critical-path.interface";

/**
 * Corte cumplido: con fecha real de corte Y una cantidad mayor que 0, la misma
 * regla que el semáforo del backend (`estado_ruta_critica`, donde una cantidad
 * 0 no cuenta). `cantidad_real_corte` llega como decimal en texto ("120.00").
 */
export const isCorteDone = (data: ProductionOrderCriticalPath): boolean =>
  Boolean(data.fecha_real_corte) && Number(data.cantidad_real_corte ?? 0) > 0;

/**
 * Etapas de la ruta crítica, en el orden del backend, con el dato GUARDADO que
 * marca cada una como cumplida. Solo alimentan el resumen de avance y el
 * encabezado de cada sección: no cambian qué se captura ni qué se envía. Desde
 * EC-1130 son cuatro: desarrollo de producto ya no es etapa.
 */
export const CRITICAL_PATH_STAGES = [
  { key: "telas", title: "Telas y avíos", isDone: (d: ProductionOrderCriticalPath) => Boolean(d.kit_completo) },
  { key: "trazo", title: "Trazo", isDone: (d: ProductionOrderCriticalPath) => Boolean(d.fecha_trazo) },
  { key: "corte", title: "Corte", isDone: isCorteDone },
  { key: "produccion", title: "Producción", isDone: (d: ProductionOrderCriticalPath) => Boolean(d.corte_recibido) },
] as const;

export type CriticalPathStageKey = (typeof CRITICAL_PATH_STAGES)[number]["key"];
