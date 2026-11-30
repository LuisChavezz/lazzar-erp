/** Prefijo de todos los detalles de embarque (lo invalida "Actualizar datos" del listado). */
export const PACKING_DETAIL_QUERY_KEY = ["packing-detail"] as const;

/**
 * Detalle de UN embarque (`GET /wms/packings/{id}/`). Fuera del prefijo del
 * listado (`PACKINGS_KEY`) a propósito: es la forma completa (con renglones) y
 * no se relee cada vez que cambia la lista.
 */
export const packingDetailQueryKey = (id: number | null) => [...PACKING_DETAIL_QUERY_KEY, id] as const;
