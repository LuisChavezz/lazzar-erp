import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { useDefinitiveQueryError } from "@/src/hooks/useDefinitiveQueryError";
import { isNotFoundOrForbiddenError } from "@/src/utils/drfWriteErrors";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { getTransferenciaDetail } from "../services/actions";
import type { TransferenciaDetail } from "../interfaces/stock-transfer.interface";

/**
 * Lee el detalle de UN traspaso (`GET /wms/transferencias/{id}/`).
 *
 * `id: number` con `0` como valor centinela de "sin selección" (`enabled: id >
 * 0`) — mismo patrón que `useCuentaPorCobrarDetail`/`useStockMovementDetail`
 * (`0` nunca es un id real). El diálogo se monta solo al abrirse (ver
 * `StockTransfersColumns`) y SIEMPRE con el `id` real de la fila, así que
 * renderizar la tabla no dispara ninguna petición de detalle: `enabled` es la
 * segunda barrera, no la única.
 *
 * Llave con namespace propio (`["transferencia-detail", id]`), NO colgada del
 * prefijo `["transferencias"]` del listado: ese prefijo es exactamente el que
 * invalida `useCreateStockTransfer` al registrar un traspaso NUEVO, algo que
 * no tiene relación con refrescar el detalle YA ABIERTO de otro traspaso.
 * Mismo razonamiento que `useCuentaPorCobrarDetail`.
 *
 * **El 403 y el 404 son DEFINITIVOS** (`isNotFoundOrForbiddenError`, como en
 * `useSupplier`): no se reintentan ni conservan lo ya cargado (un permiso
 * perdido a media sesión vacía el cuerpo y quita "Revertir"), y se exponen como
 * `isNotFound`. El detalle también se abre desde un picking, cuyo usuario
 * puede no ver la TR. `definitiveError` trae ese error de la caché
 * (`useDefinitiveQueryError`) para que el diálogo muestre el motivo del 403
 * (EC-1101).
 *
 * Ningún otro 4xx se reintenta solo (`retryUnlessClientError`). Red, 5xx, 408 y
 * 429 conservan el reintento global, y el diálogo ofrece "Reintentar" con el
 * mismo criterio (`isRetryableLoadError`). Un refetch fallido por otra causa
 * conserva los datos y avisa por toast.
 */
export const useTransferenciaDetail = (id: number) => {
  const queryKey = ["transferencia-detail", id];
  const { data, isLoading, isFetching, isInitialError, isDefinitiveError, error, errorUpdatedAt, refetch } =
    useGuardedQuery<TransferenciaDetail>(
      {
        queryKey,
        queryFn: () => getTransferenciaDetail(id),
        enabled: id > 0,
        retry: retryUnlessClientError,
      },
      {
        toastId: "transferencia-detail-refetch-error",
        errorMessage: "No se pudo actualizar el traspaso. Mostrando datos anteriores.",
        isDefinitiveError: isNotFoundOrForbiddenError,
      },
    );
  const definitiveError = useDefinitiveQueryError(queryKey, isDefinitiveError, errorUpdatedAt);

  return {
    data,
    isLoading,
    isFetching,
    isInitialError,
    isNotFound: isDefinitiveError,
    /** El 403/404 que dejó la consulta en `isNotFound` (o `null`). */
    definitiveError,
    error,
    refetch,
  };
};
