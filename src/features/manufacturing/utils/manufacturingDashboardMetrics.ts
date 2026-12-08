import { EMBROIDERY_STATUS_CANCELLED, EMBROIDERY_STATUS_FINISHED } from "@/src/features/embroidery/constants/embroideryStatus";
import { PRODUCTION_ORDER_STATUS_CODE } from "@/src/features/production-orders/constants/productionOrderStatus";
import type { OrderStatusSummary } from "../interfaces/orderStatusSummary.interface";

/**
 * Agrupaciones de negocio del dashboard de Producción, como funciones puras
 * sobre el `resumen/` por estatus de cada sección (EC-1047). Son las mismas
 * reglas que antes se aplicaban contando el listado completo; el backend solo
 * da los conteos crudos por estatus (EC-1046).
 *
 * `por_estatus` trae todos los estatus del catálogo (con cero) más cualquier
 * valor fuera de él que exista en los datos. Por eso cada grupo "todo menos X"
 * se calcula restando del total: un estatus desconocido cuenta donde contaba
 * al recorrer las filas.
 */

const countOf = (summary: OrderStatusSummary, estatus: number) =>
  summary.por_estatus
    .filter((entry) => entry.estatus === estatus)
    .reduce((sum, entry) => sum + entry.ordenes, 0);

const countIn = (summary: OrderStatusSummary, estatuses: ReadonlySet<number>) =>
  summary.por_estatus
    .filter((entry) => estatuses.has(entry.estatus))
    .reduce((sum, entry) => sum + entry.ordenes, 0);

// ── Órdenes de producción ─────────────────────────────────────────────────────
// `estatus_op` 1-7: 1 Pendiente, 2 Preparación, 3 En producción, 4 Revisión,
// 5 Completado, 6 Detenido, 7 Cancelado.

const OP_IN_PRODUCTION = 3;
/** En curso o detenidas: todo lo que no está completado ni cancelado. */
const OP_ACTIVE: ReadonlySet<number> = new Set([1, 2, 3, 4, PRODUCTION_ORDER_STATUS_CODE.STOPPED]);

export interface ProductionOrderMetrics {
  /** Todas las OPs, canceladas incluidas: base de las distribuciones. */
  all: number;
  /** Sin canceladas: lo que suma a la tarjeta del módulo y a los totales. */
  counted: number;
  active: number;
  inProduction: number;
  completed: number;
  /** Detenidas (estatus 6): son las "alertas" del dashboard. */
  stopped: number;
  /**
   * Estatus con al menos una OP, ascendente por código; suma `all`. Los de
   * cero no se listan, igual que cuando se contaban las filas.
   */
  byStatus: Array<{ estatus: number; display: string | null; count: number }>;
}

export const getProductionOrderMetrics = (summary: OrderStatusSummary): ProductionOrderMetrics => {
  const all = summary.total.ordenes;
  return {
    all,
    counted: all - countOf(summary, PRODUCTION_ORDER_STATUS_CODE.CANCELLED),
    active: countIn(summary, OP_ACTIVE),
    inProduction: countOf(summary, OP_IN_PRODUCTION),
    completed: countOf(summary, PRODUCTION_ORDER_STATUS_CODE.COMPLETED),
    stopped: countOf(summary, PRODUCTION_ORDER_STATUS_CODE.STOPPED),
    byStatus: summary.por_estatus
      .filter((entry) => entry.ordenes > 0)
      .map((entry) => ({ estatus: entry.estatus, display: entry.estatus_display, count: entry.ordenes }))
      .sort((a, b) => a.estatus - b.estatus),
  };
};

// ── Tarjetas de módulo ────────────────────────────────────────────────────────

export interface ModuleCardMetrics {
  /** Sin canceladas. */
  total: number;
  activas: number;
  completas: number;
  /** Detenidas. */
  alertas: number;
}

/** Tarjeta del módulo de OP: las mismas cifras que sus KPIs. */
export const productionOrderModuleMetrics = (metrics: ProductionOrderMetrics): ModuleCardMetrics => ({
  total: metrics.counted,
  activas: metrics.active,
  completas: metrics.completed,
  alertas: metrics.stopped,
});

/**
 * Bordado (`estatus_bordado` 1-8): sin el 8 (Cancelado) en ningún conteo;
 * activas = todo lo vigente salvo el 7 (Finalizado), es decir 1-6 con las
 * detenidas; alertas = 6 (Detenido).
 */
export const getEmbroideryModuleMetrics = (summary: OrderStatusSummary): ModuleCardMetrics => {
  const total = summary.total.ordenes - countOf(summary, EMBROIDERY_STATUS_CANCELLED);
  const completas = countOf(summary, EMBROIDERY_STATUS_FINISHED);
  return { total, activas: total - completas, completas, alertas: countOf(summary, 6) };
};

const SERVICE_ORDER_ACTIVE: ReadonlySet<number> = new Set([1, 2, 3, 4]);

/**
 * Corte de Manga y Reflejante (esquema 1-7): 7 Cancelado fuera del total;
 * activas 1-4 (sin las detenidas, a diferencia de OP y OB); completas 5;
 * alertas 6.
 */
export const getServiceOrderModuleMetrics = (summary: OrderStatusSummary): ModuleCardMetrics => ({
  total: summary.total.ordenes - countOf(summary, 7),
  activas: countIn(summary, SERVICE_ORDER_ACTIVE),
  completas: countOf(summary, 5),
  alertas: countOf(summary, 6),
});
