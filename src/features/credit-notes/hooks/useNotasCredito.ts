import { keepPreviousData } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { getNotasCredito, type NotaCreditoListParams } from "../services/actions";
import type { NotaCreditoListRow } from "../interfaces/credit-note.interface";

/**
 * Listado de notas de crédito, con sus filtros de servidor ya validados
 * (`CREDIT_NOTES_TABLE`). Mismo molde que `useInvoices`: llave
 * `["credit-notes", "list", filtros]`, también sin filtros (`{}`), así que la
 * lista sin filtrar y las opciones de los filtros comparten UNA petición. Las
 * mutaciones invalidan el prefijo `["credit-notes"]`.
 *
 * Mientras llega un filtro nuevo se conservan las filas del anterior, con
 * `isPlaceholderData` en `true` y `hasLoaded` en `false`: esas filas NO son las
 * del filtro vigente. Un 4xx (un filtro que el backend rechaza) no se
 * reintenta. No expone el `isError` crudo (ver `useGuardedQuery`).
 */
export const useNotasCredito = (params: NotaCreditoListParams = {}) => {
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
  } = useGuardedQuery<NotaCreditoListRow[]>(
    {
      queryKey: ["credit-notes", "list", params],
      queryFn: () => getNotasCredito(params),
      placeholderData: keepPreviousData,
      retry: retryUnlessClientError,
    },
    { toastId: "credit-notes-refetch-error" },
  );

  return {
    notasCredito: data ?? [],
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
