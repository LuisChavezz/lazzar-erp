/** Prefijo de TODAS las consultas del listado de envíos (lista y filtros): se invalida por él. */
export const SHIPMENTS_KEY = ["shipments"] as const;

/** Prefijo de todos los detalles de envío. */
export const SHIPMENT_DETAIL_QUERY_KEY = ["shipment-detail"] as const;

/**
 * Detalle de UN envío (`GET /wms/despachos/{id}/`). Fuera del prefijo del
 * listado (`SHIPMENTS_KEY`) a propósito: es la forma completa (con renglones) y
 * las escrituras sobre las filas no deben tocarlo.
 */
export const shipmentDetailQueryKey = (id: number | null) => [...SHIPMENT_DETAIL_QUERY_KEY, id] as const;
