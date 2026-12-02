/**
 * Orígenes válidos del detalle 360° del pedido (`/orders/[id]?from=<origen>`).
 *
 * Cada llave nombra el listado o página que enlazó al detalle y decide a dónde
 * vuelve su "Volver" (`BACK_TARGETS` en `PedidoDetailContent`, tipado con
 * `Record<PedidoDetailOrigin, …>` para que cada origen tenga destino). Vive en
 * su propio módulo para que las columnas (`PedidoFolioLink`) y el detalle lo
 * importen sin depender uno del otro.
 */
export const PEDIDO_DETAIL_ORIGINS = [
  "operations",
  "scheduled-orders",
  "wms",
  "wms-surtidos",
  "picking",
  "order-fulfillment",
  "sales-digital-stock",
  "operations-digital-stock",
  "quality",
  "receipts",
  "packing",
  "shipping",
  "procurement",
  "sales",
  "embroidery",
  "reflective",
  "corte-manga",
  "production-orders",
  "pre-orders",
  "purchase-orders",
  "customers",
  "invoice",
  "opportunities",
  "notifications",
  "document-audit",
  "home",
] as const;

export type PedidoDetailOrigin = (typeof PEDIDO_DETAIL_ORIGINS)[number];

/**
 * Parámetros que acompañan al origen `invoice`: la factura a la que vuelve
 * "Volver" y la hoja en que estaba. Se validan en `PedidoDetailContent`.
 */
export const INVOICE_ORIGIN_ID_PARAM = "factura";
export const INVOICE_ORIGIN_SHEET_PARAM = "factura_sheet";

/**
 * Parámetro que acompaña al origen `opportunities`: la oportunidad a la que
 * vuelve "Volver". Se valida en `PedidoDetailContent`. Puede venir además
 * `lista` (`OPPORTUNITY_LIST_PARAM`, de oportunidades): el estado del listado
 * del que se llegó a esa oportunidad, que se le devuelve al volver. Los
 * orígenes `receipts` y `quality` usan su propio `lista`
 * (`RECEIPTS_LIST_PARAM`, `QUALITY_LIST_PARAM`).
 */
export const OPPORTUNITY_ORIGIN_ID_PARAM = "oportunidad";

/** Ruta del detalle 360° del pedido, sin query (la que evalúa el proxy). */
export const pedidoDetailPath = (pedidoId: number) => `/orders/${pedidoId}`;

/**
 * Enlace al detalle 360° con su origen tipado, más los parámetros extra que
 * ese origen necesite para su "Volver" (p. ej. `factura` del origen `invoice`).
 */
export const pedidoDetailHref = (
  pedidoId: number,
  from: PedidoDetailOrigin,
  query?: Record<string, string>,
) => `${pedidoDetailPath(pedidoId)}?${new URLSearchParams({ from, ...query }).toString()}`;

/**
 * Estrecha el `?from=` crudo de la URL. Compara contra el arreglo (no contra
 * las llaves de un objeto), así que `constructor`/`toString` no pasan.
 */
export function isPedidoDetailOrigin(value: string | undefined): value is PedidoDetailOrigin {
  return value !== undefined && (PEDIDO_DETAIL_ORIGINS as readonly string[]).includes(value);
}
