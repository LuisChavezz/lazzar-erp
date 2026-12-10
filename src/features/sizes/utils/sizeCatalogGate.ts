/**
 * Estado del catálogo de tallas para una vista que ORDENA tallas con él
 * (`sizeOrder.ts`). Sin catálogo el orden sería el de llegada, que en algunas
 * vistas parece válido sin serlo; esas vistas esperan a `"ready"`.
 *
 * - `"ready"`: el catálogo cargó al menos una vez (un refetch fallido conserva
 *   lo cargado, `useGuardedQuery`).
 * - `"error"`: nunca cargó y la consulta falló.
 * - `"loading"`: todavía no hay respuesta.
 */
export type SizeCatalogGateState = "loading" | "error" | "ready";

export function sizeCatalogGateState({
  hasLoaded,
  isInitialError,
}: {
  hasLoaded: boolean;
  isInitialError: boolean;
}): SizeCatalogGateState {
  if (hasLoaded) return "ready";
  return isInitialError ? "error" : "loading";
}
