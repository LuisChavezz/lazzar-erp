import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { packingDetailQueryKey } from "../constants/packingQueryKeys";
import { getPackingDetail } from "../services/actions";
import type { Packing } from "../interfaces/packing.interface";

/**
 * Detalle de un packing (`GET /wms/packings/{id}/`). Llave
 * `["packing-detail", id]`.
 *
 * Mismo patrón que `usePickingDetail`: id nullable y `enabled` que mantiene la
 * consulta APAGADA sin un id válido, y `useGuardedQuery`: un refetch fallido
 * CONSERVA el embarque (solo toast), así que el detalle abierto —y sus acciones,
 * p. ej. tras cancelarlo (EC-945)— no se cambia por un error. El 404 (no existe
 * o fuera de alcance) es definitivo: no se reintenta ni conserva datos. Ningún
 * otro 4xx se reintenta solo (`retryUnlessClientError`, EC-1101): red, 5xx, 408
 * y 429 conservan el reintento global, y el diálogo ofrece "Reintentar" con el
 * mismo criterio (`isRetryableLoadError`).
 *
 * Lo usan el listado de Embarque, la hoja "Documentos" del detalle de pedido y
 * la bitácora.
 */
export const usePackingDetail = (id: number | null) => {
  const { data, isLoading, isFetching, isInitialError, isDefinitiveError, error, refetch } =
    useGuardedQuery<Packing>(
      {
        queryKey: packingDetailQueryKey(id),
        queryFn: () => getPackingDetail(id as number),
        enabled: id !== null && id > 0,
        retry: retryUnlessClientError,
      },
      {
        toastId: "packing-detail-refetch-error",
        errorMessage: "No se pudo actualizar el embarque. Se muestran los datos anteriores.",
        isDefinitiveError: isNotFoundError,
      },
    );

  return { packing: data, isLoading, isFetching, isInitialError, isNotFound: isDefinitiveError, error, refetch };
};
