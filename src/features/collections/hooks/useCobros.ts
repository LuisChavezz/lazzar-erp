import { keepPreviousData } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { getCobros, type CobroListParams } from "../services/actions";
import type { Cobro } from "../interfaces/collection.interface";

/**
 * Listado de cobros, con sus filtros de servidor ya validados
 * (`COLLECTIONS_TABLE`). Mismo molde que `usePagos`: llave
 * `["cobros", "list", filtros]`, también sin filtros (`{}`), así que la lista sin
 * filtrar, las opciones de los filtros y la sección "Cobros" del detalle de CxC
 * comparten UNA consulta. Las mutaciones releen el prefijo `["cobros"]`
 * (`refreshCobroLists`).
 *
 * Mientras llega un filtro nuevo se conservan las filas del anterior, con
 * `isPlaceholderData` en `true` y `hasLoaded` en `false`: esas filas NO son las
 * del filtro vigente. Un 4xx (un filtro que el backend rechaza) no se
 * reintenta. No expone el `isError` crudo (ver `useGuardedQuery`).
 */
export const useCobros = (params: CobroListParams = {}) => {
  const {
    data,
    dataUpdatedAt,
    hasLoaded,
    isLoading,
    isFetching,
    isPlaceholderData,
    isInitialError,
    error,
    refetch,
  } = useGuardedQuery<Cobro[]>(
    {
      queryKey: ["cobros", "list", params],
      queryFn: () => getCobros(params),
      placeholderData: keepPreviousData,
      retry: retryUnlessClientError,
    },
    { toastId: "cobros-refetch-error" },
  );

  return {
    cobros: data ?? [],
    dataUpdatedAt,
    hasLoaded,
    isLoading,
    isFetching,
    isPlaceholderData,
    isInitialError,
    error,
    refetch,
  };
};
