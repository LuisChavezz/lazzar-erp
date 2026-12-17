import { productionOrderDetailPath } from "@/src/constants/workOrderRoutes";
import {
  readReceiptsListParam,
  RECEIPTS_LIST_PARAM,
  RECEIPTS_LIST_PATH,
  receiptsListHref,
} from "@/src/features/receipts/utils/receiptsListQuery";
import type { BackRouteAccess } from "@/src/features/purchase-orders/constants/purchaseOrderDetailOrigins";

/**
 * Orígenes válidos del detalle de una OP
 * (`/manufacturing/production-orders/[id]?from=<origen>`), mismo patrón que
 * `pedidoDetailOrigins` del detalle de pedido. Sin `from` o con uno
 * desconocido se vuelve al listado de órdenes de producción. Nunca se navega a
 * una URL tomada de la query: solo a destinos fijos o armados con valores
 * validados.
 *
 * - `receipts`: el folio de origen de Recepciones de WMS (EC-1124). Vuelve a
 *   Recepciones con la vista de su `?lista=`, validada con las definiciones de
 *   sus tablas (`readReceiptsListParam`).
 */
export const PRODUCTION_ORDER_DETAIL_ORIGINS = ["receipts"] as const;

export type ProductionOrderDetailOrigin = (typeof PRODUCTION_ORDER_DETAIL_ORIGINS)[number];

/**
 * Estrecha el `?from=` crudo de la URL. Compara contra el arreglo (no contra
 * las llaves de un objeto), así que `constructor`/`toString` no pasan.
 */
export function isProductionOrderDetailOrigin(
  value: string | undefined,
): value is ProductionOrderDetailOrigin {
  return value !== undefined && (PRODUCTION_ORDER_DETAIL_ORIGINS as readonly string[]).includes(value);
}

/**
 * URL del detalle de una OP con su origen. `query` lleva el contexto del
 * origen (para `receipts`, `lista` con la vista de Recepciones). Sin origen,
 * `productionOrderDetailPath`.
 */
export const productionOrderDetailHref = (
  id: number,
  from: ProductionOrderDetailOrigin,
  query?: Record<string, string>,
): string => `${productionOrderDetailPath(id)}?${new URLSearchParams({ from, ...query }).toString()}`;

/** Parámetros crudos de la query que alimentan el "Volver". */
export interface ProductionOrderBackParams {
  [RECEIPTS_LIST_PARAM]?: string | string[];
}

// ── "Volver" ─────────────────────────────────────────────────────────────────
// La flecha la pinta el icono del enlace, por eso el label no la lleva.

export interface ProductionOrderBackTarget {
  href: string;
  label: string;
}

export const DEFAULT_PRODUCTION_ORDER_BACK: ProductionOrderBackTarget = {
  href: "/manufacturing/production-orders",
  label: "Volver a Órdenes de Producción",
};

/**
 * Resuelve el "Volver" a partir del `?from=` crudo. Como en el detalle de
 * pedido, sin acceso a la pantalla de origen se vuelve al listado de OP en vez
 * de a una ruta que el proxy rebotaría. Mientras la sesión carga (`isPending`)
 * se conserva el destino del origen: cae al default solo cuando los permisos
 * ya cargaron y lo niegan. Exportada para probarla.
 */
export function resolveProductionOrderBack(
  from: string | undefined,
  params: ProductionOrderBackParams,
  access: BackRouteAccess,
): ProductionOrderBackTarget {
  if (!isProductionOrderDetailOrigin(from)) return DEFAULT_PRODUCTION_ORDER_BACK;
  // `receipts`, el único origen por ahora.
  if (!access.isPending && !access.canOpen(RECEIPTS_LIST_PATH)) return DEFAULT_PRODUCTION_ORDER_BACK;
  return {
    href: receiptsListHref(readReceiptsListParam(params[RECEIPTS_LIST_PARAM])),
    label: "Volver a Recepciones",
  };
}
