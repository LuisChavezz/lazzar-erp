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

/**
 * Stock digital por renglón de un documento (EC-978) con
 * `GET /ventas/stock-digital/?variantes=` en bloques de 200.
 *
 * - Los `null` (muestras, tallas sin variante) se descartan; con la lista
 *   vacía o `enabled: false` no hay petición.
 * - `byVariant`: `Map` por `variante_id`; `undefined` hasta la primera
 *   respuesta. Un id que el backend omitió no está en el mapa.
 * - `isError`: solo si nunca cargó; un refetch fallido conserva las cifras y
 *   avisa por toast (`useGuardedQuery`).
 */
export const useDigitalStockByVariants = (
  variantIds: readonly (number | null | undefined)[],
  { enabled = true }: { enabled?: boolean } = {},
) => {
  const ids = normalizeVariantIds(variantIds);
  const active = enabled && ids.length > 0;
  const query = useGuardedQuery(
    {
      queryKey: digitalStockByVariantsKey(ids),
      queryFn: () => fetchDigitalStockByVariants(ids, getDigitalStockPage),
      enabled: active,
    },
    {
      toastId: "digital-stock-by-variants-refetch-error",
      errorMessage: "No se pudo actualizar el stock digital. Se muestran las cifras anteriores.",
    },
  );
  return {
    byVariant: active ? query.data : undefined,
    /** Pidiendo por primera vez: celdas con marcador neutro. */
    isLoading: active && query.isLoading,
    isError: active && query.isInitialError,
  };
};
