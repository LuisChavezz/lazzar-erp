import { csvEnumParam, defineServerTable } from "@/src/utils/serverTableParams";

/**
 * Listado de órdenes de producción en MODO SERVIDOR (EC-1047, sobre EC-1063).
 * Todo PURO.
 *
 * - **Pestaña** (`?tab=`; "En curso" sin parámetro): En curso pide
 *   `estatus_op=1,2,3,4,6` y Terminadas `5,7` (`isClosedProductionOrderStatus`).
 *   El estatus del encabezado es uno de la pestaña.
 * - **Paginación** `page`/`page_size` (el listado de OP no acepta
 *   `limit`/`offset`; tope 200 por página).
 * - **Orden**: la lista blanca del backend; por defecto `-fecha_inicio` (el
 *   suyo), con su desempate fijo (`-pk`). `op_id` no está en la lista.
 * - **Conteos**: `resumen/` con los criterios salvo `estatus_op` y el orden.
 *
 * Sin filtro por mes de "Fecha inicio" ni de "Fecha fin": el backend solo
 * filtra fechas sobre la entrega estimada (`fecha_desde`/`fecha_hasta`).
 */

export const PRODUCTION_ORDER_TABS = ["curso", "terminadas"] as const;
export type ProductionOrderTab = (typeof PRODUCTION_ORDER_TABS)[number];
export const PRODUCTION_ORDER_DEFAULT_TAB: ProductionOrderTab = "curso";

export const PRODUCTION_ORDER_TAB_STATUSES: Record<ProductionOrderTab, readonly string[]> = {
  curso: ["1", "2", "3", "4", "6"],
  terminadas: ["5", "7"],
};

/** Lista blanca de `ordering` (EC-1063); una columna sin nombre aquí no ordena. */
export const PRODUCTION_ORDER_ORDERING_FIELDS = [
  "folio_op",
  "pedido",
  "centro_confeccion",
  "fecha_pedido",
  "fecha_vence",
  "cantidad_total",
  "ruta_critica",
  "fecha_inicio",
  "fecha_fin",
  "estatus_op",
] as const;

const tabDefinition = (tab: ProductionOrderTab) =>
  defineServerTable({
    filters: { estatus_op: csvEnumParam(PRODUCTION_ORDER_TAB_STATUSES[tab]) },
    search: { param: "search" },
    ordering: { fields: PRODUCTION_ORDER_ORDERING_FIELDS, default: "-fecha_inicio" },
  });

/** Definición de cada pestaña: mismas claves, el estatus acotado a la pestaña. */
export const PRODUCTION_ORDERS_TABLES = {
  curso: tabDefinition("curso"),
  terminadas: tabDefinition("terminadas"),
} as const;

/** Petición del listado: la de la tabla con los estatus de la pestaña si el encabezado no filtra uno. */
export const productionOrderListRequest = (
  tab: ProductionOrderTab,
  request: Readonly<Record<string, string | number>>,
): Record<string, string | number> => ({
  ...request,
  estatus_op: request.estatus_op ?? PRODUCTION_ORDER_TAB_STATUSES[tab].join(","),
});

/** Parámetros de `resumen/`: los criterios sin estatus ni orden. */
export const productionOrderResumenParams = (criteria: Readonly<Record<string, string>>) =>
  Object.fromEntries(Object.entries(criteria).filter(([key]) => key !== "estatus_op" && key !== "ordering"));

/**
 * Llaves de la tabla bajo `["production-orders"]`: las invalidaciones de ese
 * prefijo (cambios de estatus, ruta crítica, recepciones, crear OP) la
 * alcanzan, y `patchCachedRowById` corrige sus páginas `{ results }`. La
 * entrada exacta `["production-orders"]` (el arreglo plano sin parámetros que
 * usan TimeTracking y el selector de OP de SM) no cambia.
 */
export const productionOrdersTableKey = (tab: ProductionOrderTab) => ["production-orders", "tabla", tab] as const;
