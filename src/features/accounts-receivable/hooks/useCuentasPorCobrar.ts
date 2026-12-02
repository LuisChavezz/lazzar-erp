import { keepPreviousData } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { getCuentasPorCobrar } from "../services/actions";
import type {
  CuentaPorCobrarList,
  CuentaPorCobrarQueryParams,
} from "../interfaces/accounts-receivable.interface";

interface UseCuentasPorCobrarOptions {
  /**
   * `"always"`: este observador vuelve a pedir la lista al montarse aunque la
   * caché siga fresca (el selector de facturas de notas de crédito, que decide
   * con los campos del CFDI que trae cada CxC; igual que `useCobrableCxcs` en
   * cobros). Mientras tanto se leen los datos en caché. Sin la opción, el
   * `refetchOnMount` por defecto.
   */
  refetchOnMount?: "always";
}

/**
 * useCuentasPorCobrar
 *
 * Lee `GET /finanzas/cuentas-por-cobrar/`, que devuelve un arreglo plano (no
 * pagina). Mismo molde que `useInvoices` y `useNotasCredito` (EC-1008): llave
 * `["accounts-receivable", "list", params]`, también sin parámetros (`{}`), así
 * que la lista completa —la de los KPIs, la alerta, la antigüedad, las opciones
 * de los filtros y los diálogos de Cobros— es UNA sola petición. Toda
 * invalidación por el prefijo `["accounts-receivable"]` la alcanza.
 *
 * Mientras llega un filtro nuevo se conservan las filas del anterior, con
 * `isPlaceholderData` en `true` y `hasLoaded` en `false`: esas filas NO son las
 * del filtro vigente. Un 4xx (un filtro que el backend rechaza) no se
 * reintenta. No expone el `isError` crudo (ver `useGuardedQuery`): un refetch
 * fallido conserva los datos y avisa por toast, una sola vez aunque varios
 * componentes usen el hook (comparten `toastId`).
 */
export const useCuentasPorCobrar = (
  params: CuentaPorCobrarQueryParams = {},
  { refetchOnMount }: UseCuentasPorCobrarOptions = {},
) => {
  const {
    data,
    dataUpdatedAt,
    errorUpdatedAt,
    isFetchedAfterMount,
    hasLoaded,
    isLoading,
    isFetching,
    isPlaceholderData,
    isInitialError,
    error,
    refetch,
  } = useGuardedQuery<CuentaPorCobrarList[]>(
    {
      queryKey: ["accounts-receivable", "list", params],
      queryFn: () => getCuentasPorCobrar(params),
      placeholderData: keepPreviousData,
      retry: retryUnlessClientError,
      ...(refetchOnMount ? { refetchOnMount } : {}),
    },
    { toastId: "accounts-receivable-refetch-error" },
  );

  return {
    cuentas: data ?? [],
    dataUpdatedAt,
    errorUpdatedAt,
    isFetchedAfterMount,
    hasLoaded,
    isLoading,
    isFetching,
    isPlaceholderData,
    isInitialError,
    error,
    refetch,
  };
};
