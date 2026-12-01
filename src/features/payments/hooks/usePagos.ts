import { keepPreviousData } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { getPagos, type PagoListParams } from "../services/actions";
import type { Pago } from "../interfaces/payment.interface";

/**
 * Listado de pagos a proveedor, con sus filtros de servidor ya validados
 * (`PAYMENTS_TABLE`). Mismo molde que `useNotasCredito`: llave
 * `["pagos", "list", filtros]`, también sin filtros (`{}`), así que la lista sin
 * filtrar y las opciones de los filtros comparten UNA petición. Las mutaciones
 * (también las de cuentas por pagar) invalidan el prefijo `["pagos"]`.
 *
 * Mientras llega un filtro nuevo se conservan las filas del anterior, con
 * `isPlaceholderData` en `true` y `hasLoaded` en `false`: esas filas NO son las
 * del filtro vigente. Un 4xx (un filtro que el backend rechaza) no se
 * reintenta. No expone el `isError` crudo (ver `useGuardedQuery`).
 */
export const usePagos = (params: PagoListParams = {}) => {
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
  } = useGuardedQuery<Pago[]>(
    {
      queryKey: ["pagos", "list", params],
      queryFn: () => getPagos(params),
      placeholderData: keepPreviousData,
      retry: retryUnlessClientError,
    },
    { toastId: "pagos-refetch-error" },
  );

  return {
    pagos: data ?? [],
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
