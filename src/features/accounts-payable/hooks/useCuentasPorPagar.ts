import { keepPreviousData } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { getCuentasPorPagar } from "../services/actions";
import type {
  CuentaPorPagar,
  CuentaPorPagarQueryParams,
} from "../interfaces/accounts-payable.interface";

/** Prefijo de las variantes del listado (con y sin filtros). */
export const CUENTAS_POR_PAGAR_LIST_KEY = ["cuentas-por-pagar", "list"] as const;

/**
 * useCuentasPorPagar
 *
 * Listado de cuentas por pagar (`GET /finanzas/cuentas-por-pagar/`). La respuesta
 * es un arreglo plano (sin paginación): los filtros de `params` van al SERVIDOR y
 * `DataTable` busca, ordena y pagina en memoria. Mismo molde que
 * `useCuentasPorCobrar`.
 *
 * LLAVE: `["cuentas-por-pagar", "list", params]`, también con `{}`: sin filtros,
 * el listado, las opciones de la barra y el selector de facturas del alta
 * comparten una petición. El prefijo `["cuentas-por-pagar"]` es el que invalidan
 * Pagos (`refreshPagoEffects`), Facturas de proveedor y las mutaciones de CxP;
 * bajo él viven también el detalle (`["cuentas-por-pagar", "detail", id]`, un
 * objeto) y el selector de Pagos (`["cuentas-por-pagar", proveedorId]`, otra
 * consulta). Quien escriba en la caché por ese prefijo debe tocar solo arreglos
 * (ver `useDeleteCuentaPorPagar`).
 *
 * `placeholderData: keepPreviousData`: al cambiar un filtro se conservan las
 * filas del anterior (`isPlaceholderData`) mientras llega el nuevo. Un `400` (un
 * filtro inválido) no se reintenta.
 */
export const useCuentasPorPagar = (
  params: CuentaPorPagarQueryParams = {},
  /**
   * `refetchOnMount: "always"`: relee al montar aunque la caché esté fresca (el
   * Paso 1 del alta manual de CxP, que no debe decidir con un listado viejo).
   * Sin la opción, el comportamiento de siempre.
   */
  { refetchOnMount }: { refetchOnMount?: "always" } = {},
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
  } = useGuardedQuery<CuentaPorPagar[]>(
    {
      queryKey: [...CUENTAS_POR_PAGAR_LIST_KEY, params],
      queryFn: () => getCuentasPorPagar(params),
      placeholderData: keepPreviousData,
      retry: retryUnlessClientError,
      ...(refetchOnMount ? { refetchOnMount } : {}),
    },
    { toastId: "cuentas-por-pagar-refetch-error" },
  );

  return {
    cuentasPorPagar: data ?? [],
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
