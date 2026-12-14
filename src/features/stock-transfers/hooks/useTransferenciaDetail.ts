import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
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
 * **El 404 es DEFINITIVO** (otra sucursal o inexistente: el backend los acota
 * en el queryset): no se reintenta ni conserva lo ya cargado, y se expone como
 * `isNotFound`. El 403 (sin los códigos de lectura del detalle) ya no lo es
 * (EC-1101): es un error de carga como los demás, para que el diálogo muestre
 * su motivo (`error` solo existe en `isInitialError`). El detalle también se
 * abre desde un picking, cuyo usuario puede no ver la TR.
 *
 * Ningún 4xx se reintenta solo (`retryUnlessClientError`): el 403 tampoco. Red,
 * 5xx, 408 y 429 conservan el reintento global, y el diálogo ofrece
 * "Reintentar" con el mismo criterio (`isRetryableLoadError`). Un refetch
 * fallido que no sea 404 conserva los datos y avisa por toast.
 */
export const useTransferenciaDetail = (id: number) => {
  const { data, isLoading, isFetching, isInitialError, isDefinitiveError, error, refetch } =
    useGuardedQuery<TransferenciaDetail>(
      {
        queryKey: ["transferencia-detail", id],
        queryFn: () => getTransferenciaDetail(id),
        enabled: id > 0,
        retry: retryUnlessClientError,
      },
      {
        toastId: "transferencia-detail-refetch-error",
        errorMessage: "No se pudo actualizar el traspaso. Mostrando datos anteriores.",
        isDefinitiveError: isNotFoundError,
      },
    );

  return { data, isLoading, isFetching, isInitialError, isNotFound: isDefinitiveError, error, refetch };
};
