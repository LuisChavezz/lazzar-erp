import { keepPreviousData } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { getInvoices, type InvoiceListParams } from "../services/actions";
import type { InvoiceListRow } from "../interfaces/invoice.interface";

interface UseInvoicesOptions {
  /**
   * Oculta las facturas eliminadas (baja lógica, `activo === false`): el
   * listado del backend las incluye. Filtra en ESTE observador (`select`), así
   * que la caché y los demás consumidores siguen viendo todas las filas. Lo
   * usan el listado de facturas y sus KPIs.
   */
  excludeDeleted?: boolean;
  /** Filtros de servidor, ya validados (`INVOICES_TABLE`). */
  params?: InvoiceListParams;
}

/** Filas sin las facturas eliminadas; un `activo` ausente cuenta como activa. */
const withoutDeletedInvoices = (rows: InvoiceListRow[]): InvoiceListRow[] =>
  rows.filter((row) => row.activo !== false);

/**
 * Listado de facturas. Llave `["invoices", "list", filtros]`, también sin
 * filtros (`{}`): así la lista sin filtrar, los KPIs y las opciones de los
 * filtros comparten UNA petición. Las mutaciones invalidan el prefijo
 * `["invoices"]`.
 *
 * Mientras llega un filtro nuevo se conservan las filas del anterior, con
 * `isPlaceholderData` en `true` y `hasLoaded` en `false`: esas filas NO son las
 * del filtro vigente. Un 4xx (un filtro que el backend rechaza) no se
 * reintenta. No expone el `isError` crudo (ver `useGuardedQuery`).
 */
export const useInvoices = ({ excludeDeleted, params = {} }: UseInvoicesOptions = {}) => {
  const {
    data,
    hasLoaded,
    isLoading,
    isFetching,
    isPlaceholderData,
    isInitialError,
    error,
    refetch,
  } = useGuardedQuery<InvoiceListRow[]>(
    {
      queryKey: ["invoices", "list", params],
      queryFn: () => getInvoices(params),
      placeholderData: keepPreviousData,
      retry: retryUnlessClientError,
      ...(excludeDeleted ? { select: withoutDeletedInvoices } : {}),
    },
    { toastId: "invoices-refetch-error" },
  );

  return {
    invoices: data ?? [],
    hasLoaded,
    isLoading,
    isFetching,
    isPlaceholderData,
    isInitialError,
    error,
    refetch,
  };
};
