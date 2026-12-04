"use client";

import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { DIGITAL_STOCK_KEY } from "../constants/digitalStockTable";
import { getDigitalStockPage } from "../services/actions";
import {
  fetchDigitalStockByVariants,
  normalizeVariantIds,
} from "../utils/digitalStockByVariants";

/**
 * Llave del stock digital de un conjunto de variantes. Cuelga del prefijo
 * `["stock-digital"]`: `invalidateStockQueries` y "Actualizar datos" de la
 * pantalla de stock digital la refrescan. `ids` ya normalizados (ordenados y
 * sin repetidos), así que el orden de los renglones no cambia la llave.
 */
export const digitalStockByVariantsKey = (ids: readonly number[]) =>
  [...DIGITAL_STOCK_KEY, "variantes", ids] as const;

/** Sin bloques fallidos (respuesta aún no recibida o todo bien). */
const SIN_FALLAS: ReadonlySet<number> = new Set();

/**
 * Stock digital por renglón de un documento (EC-978) con
 * `GET /ventas/stock-digital/?variantes=` en bloques de 200.
 *
 * - Los `null` (muestras, tallas sin variante) se descartan; con la lista
 *   vacía, `enabled: false` o `accessPending` no hay petición.
 * - `accessPending`: el permiso aún no se resuelve (sesión cargando); las
 *   celdas se pintan como cargando para que las columnas no aparezcan de golpe.
 * - `refetchOnMount`: se pasa a `useQuery` (Programar pedido usa `"always"`,
 *   igual que su propio contexto); sin él, el de la app.
 * - `byVariant`: `Map` por `variante_id`; `undefined` hasta la primera
 *   respuesta. Un id que el backend omitió no está en el mapa.
 * - `failedIds`: ids de los bloques que fallaron cuando otros sí respondieron.
 * - `isInitialError`: solo si nunca cargó (fallaron todos los bloques); un
 *   refetch fallido conserva las cifras y avisa por toast (`useGuardedQuery`).
 * - `hasFailures` + `retry`/`isRetrying`: para el aviso con "Reintentar".
 */
export const useDigitalStockByVariants = (
  variantIds: readonly (number | null | undefined)[],
  {
    enabled = true,
    accessPending = false,
    refetchOnMount,
  }: { enabled?: boolean; accessPending?: boolean; refetchOnMount?: "always" } = {},
) => {
  const ids = normalizeVariantIds(variantIds);
  const active = enabled && !accessPending && ids.length > 0;
  const query = useGuardedQuery(
    {
      queryKey: digitalStockByVariantsKey(ids),
      queryFn: () => fetchDigitalStockByVariants(ids, getDigitalStockPage),
      enabled: active,
      ...(refetchOnMount ? { refetchOnMount } : {}),
    },
    {
      toastId: "digital-stock-by-variants-refetch-error",
      errorMessage: "No se pudo actualizar el stock digital. Se muestran las cifras anteriores.",
    },
  );
  const failedIds = (active && query.data?.failedIds) || SIN_FALLAS;
  const isInitialError = active && query.isInitialError;
  return {
    byVariant: active ? query.data?.byVariant : undefined,
    failedIds,
    /** Pidiendo por primera vez (o esperando el permiso): marcador neutro. */
    isLoading: (accessPending && ids.length > 0) || (active && query.isLoading),
    isInitialError,
    /** Algo no se pudo consultar: todo (`isInitialError`) o algún bloque. */
    hasFailures: isInitialError || failedIds.size > 0,
    retry: () => {
      void query.refetch();
    },
    isRetrying: active && query.isFetching,
  };
};
