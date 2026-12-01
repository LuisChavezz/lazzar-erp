import { keepPreviousData } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { getPolizas, type PolizaListParams } from "../services/actions";
import type { Poliza } from "../interfaces/poliza.interface";

/**
 * Listado de pólizas, con sus filtros de servidor ya validados. Mismo molde que
 * `usePagos`: llave `["polizas", "list", filtros]`, también sin filtros (`{}`),
 * así que la lista sin filtrar y las opciones de los filtros comparten UNA
 * petición. Las mutaciones (también las de facturas, cobros, pagos y bancos)
 * invalidan el prefijo `["polizas"]`.
 *
 * Mientras llega un filtro nuevo se conservan las filas del anterior, con
 * `isPlaceholderData` en `true` y `hasLoaded` en `false`: esas filas NO son las
 * del filtro vigente. Un 4xx (un filtro que el backend rechaza) no se
 * reintenta. No expone el `isError` crudo (ver `useGuardedQuery`).
 */
export const usePolizas = (params: PolizaListParams = {}) => {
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
  } = useGuardedQuery<Poliza[]>(
    {
      queryKey: ["polizas", "list", params],
      queryFn: () => getPolizas(params),
      placeholderData: keepPreviousData,
      retry: retryUnlessClientError,
    },
    { toastId: "polizas-refetch-error" },
  );

  return {
    polizas: data ?? [],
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
