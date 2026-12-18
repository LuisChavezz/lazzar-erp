import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { getAllSizes } from "../services/actions";
import { Size } from "../interfaces/size.interface";

/** Misma vigencia que `useSizes`: un catálogo chico que casi no cambia. */
const SIZE_ORDER_CACHE_MS = 60 * 60 * 1000;

/**
 * Catálogo de tallas para ORDENAR (`sizeOrder.ts`, `sizeSortingFn.ts`): incluye
 * las inactivas en su posición canónica, así que una talla dada de baja que siga
 * en existencias, una lectura RFID o una variante no cae al final.
 *
 * NO es para selectores, filtros ni formularios: incluye tallas dadas de baja y
 * las filas no las distinguen. Para ofrecer tallas usa `useSizes`.
 *
 * La llave va bajo `["sizes"]` para que las altas, ediciones y bajas de tallas,
 * que invalidan por ese prefijo, también la alcancen.
 */
export const useSizeOrderCatalog = () => {
  const { data, hasLoaded, isLoading, isFetching, isInitialError, error, refetch } = useGuardedQuery<Size[]>(
    {
      queryKey: ["sizes", "all"],
      queryFn: getAllSizes,
      staleTime: SIZE_ORDER_CACHE_MS,
      gcTime: SIZE_ORDER_CACHE_MS,
    },
    { toastId: "size-order-catalog-refetch-error" },
  );

  const sizeOrderCatalog = data ?? [];

  return {
    sizeOrderCatalog,
    hasLoaded,
    isLoading,
    isFetching,
    isInitialError,
    error,
    refetch,
  };
};
