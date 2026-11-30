import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useHasLoadedQuery } from "@/src/hooks/useHasLoadedQuery";
import { safeParseAmount } from "@/src/utils/formatCurrency";
import { getRfidReconciliationReadsPage } from "../services/actions";
import { rfidReconciliationDetailQueryKey, rfidReconciliationReadsQueryKey } from "../constants/rfidReconciliations";
import type {
  RfidReconciliationDetail,
  RfidReconciliationReadLight,
} from "../interfaces/rfid-reconciliation.interface";
import { loadLatestReads, loadReadsBefore, mergeReads, nextReadsEnd, type FetchReadsPage } from "../utils/rfidReadBlocks";
import { refreshReadsFromEnd } from "../utils/rfidReconciliationCache";

/**
 * Lecturas de un encuadre, la más reciente primero, en bloques de 100 con
 * "Cargar más" (`rfidReadBlocks`), más lo que crea esta sesión (`created`), sin
 * volver a pedir nada con cada tanda.
 *
 * Sin caché al cerrar (`gcTime: 0`): cada apertura pide el último bloque, y no
 * todos los que se hubieran cargado antes.
 *
 * Mismo contrato de errores que `useDocumentAuditList`: `isInitialError` solo si
 * nunca cargó; un refetch fallido conserva las filas y avisa por toast, y un
 * fallo al cargar más se expone en `isLoadMoreError`, junto al botón.
 */
export const useRfidReconciliationReads = (id: number, created: readonly RfidReconciliationReadLight[]) => {
  const queryClient = useQueryClient();
  const fetchPage: FetchReadsPage = (range) => getRfidReconciliationReadsPage({ id, ...range });
  const query = useInfiniteQuery({
    queryKey: rfidReconciliationReadsQueryKey(id),
    queryFn: ({ pageParam }) => {
      if (pageParam !== null) return loadReadsBefore(fetchPage, pageParam);
      const detail = queryClient.getQueryData<RfidReconciliationDetail>(rfidReconciliationDetailQueryKey(id));
      return loadLatestReads(fetchPage, safeParseAmount(detail?.resumen.total_leido));
    },
    initialPageParam: null as number | null,
    getNextPageParam: nextReadsEnd,
    enabled: id > 0,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: "always",
  });

  const { isInitialError } = useHasLoadedQuery({
    data: query.data,
    isError: query.isError && !query.isFetchNextPageError,
    errorUpdatedAt: query.errorUpdatedAt,
    toastId: "rfid-reconciliation-reads-refetch-error",
    errorMessage: "No se pudieron actualizar las lecturas. Mostrando las anteriores.",
  });

  return {
    rows: mergeReads(query.data?.pages ?? [], created),
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isInitialError,
    error: isInitialError ? query.error : null,
    hasNextPage: query.hasNextPage,
    isFetchingNextPage: query.isFetchingNextPage,
    isLoadMoreError: query.isFetchNextPageError,
    loadMore: () => query.fetchNextPage(),
    /** Vuelve a pedir solo el último bloque. */
    refreshFromEnd: () => void refreshReadsFromEnd(queryClient, id),
  };
};
