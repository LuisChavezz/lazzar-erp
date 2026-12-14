import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { getReceiptDetail } from "../services/actions";
import type { ReceiptDetail } from "../interfaces/receipt.interface";

/** Prefijo de los detalles de recepción (lo invalida "Actualizar datos" de WMS). */
export const RECEIPT_DETAIL_QUERY_KEY = ["receipt-detail"] as const;

/** Llave del detalle de una recepción (la observan los diálogos de detalle). */
export const receiptDetailQueryKey = (id: number | null) => [...RECEIPT_DETAIL_QUERY_KEY, id] as const;

/**
 * Hook compartido para el detalle de una recepción
 * (`GET /compras/recepciones/{id}/`). Es intencionalmente genérico (no filtra
 * por `tipo_origen`): lo usan los diálogos de Compras y WMS y la inspección de
 * calidad. La consulta está apagada sin una recepción seleccionada (id = null)
 * y, en un diálogo que conserva su id al cerrar, con `open` en `false`: apagada
 * conserva lo cargado (el contenido no se vacía durante la animación de cierre)
 * y no se relee al invalidar; queda vieja y se relee al reabrir. `open` es
 * opcional: quien pone su id en `null` al cerrar no lo necesita.
 *
 * Pasa por `useGuardedQuery` (EC-856): un refetch fallido CONSERVA el detalle ya
 * cargado y avisa por toast, en vez de cambiar el diálogo a su estado de error
 * (y quitarle el botón "Descargar PDF") con los datos todavía a mano. Solo una
 * carga inicial fallida es error (`isInitialError`), como antes.
 *
 * El 404 es DEFINITIVO (EC-925): una recepción dada de baja o de otra empresa
 * no se reintenta ni avisa por toast, y su detalle ya cargado se descarta
 * (`isNotFound`) en vez de seguir mostrándose con `puede_cancelar: true`.
 *
 * Ningún otro 4xx se reintenta solo (`retryUnlessClientError`, EC-1101): repetir
 * la petición da la misma respuesta. Red, 5xx, 408 y 429 conservan el reintento
 * global; los diálogos de detalle ofrecen "Reintentar" con el mismo criterio
 * (`isRetryableLoadError`).
 */
export const useReceiptDetail = (id: number | null, open = true) => {
  const { data, isLoading, isFetching, isInitialError, isDefinitiveError, error, refetch } =
    useGuardedQuery<ReceiptDetail>(
      {
        queryKey: receiptDetailQueryKey(id),
        queryFn: () => getReceiptDetail(id as number),
        enabled: open && id !== null && id > 0,
        retry: retryUnlessClientError,
      },
      {
        toastId: "receipt-detail-refetch-error",
        errorMessage: "No se pudo actualizar la recepción. Mostrando datos anteriores.",
        isDefinitiveError: isNotFoundError,
      },
    );

  return { data, isLoading, isFetching, isInitialError, isNotFound: isDefinitiveError, error, refetch };
};
