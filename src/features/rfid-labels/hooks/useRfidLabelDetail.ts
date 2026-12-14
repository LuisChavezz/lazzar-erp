import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { getEtiquetaRFID } from "../services/actions";
import { rfidLabelDetailQueryKey } from "../constants/rfidLabelQueryKeys";
import type { EtiquetaRFID } from "../interfaces/rfid-label.interface";

/**
 * Detalle de UNA impresión (`GET /wms/etiquetas-rfid/{id}/`): lo único que trae
 * sus EPC (`etiquetas`) y su `zpl_enviado`, que el listado ligero ya no manda
 * (EC-989). `0` = sin selección.
 *
 * `open`: el diálogo siempre está montado, así que la consulta se apaga al
 * cerrarlo. Apagada conserva lo cargado (el contenido no se vacía durante la
 * animación de cierre) y no se relee cuando se invalida `["etiquetas-rfid"]`
 * (refrescar el listado, registrar una impresión).
 *
 * El 404 (otra empresa/sucursal o inexistente) es DEFINITIVO: no se reintenta
 * ni conserva lo cargado. La llave cuelga de `["etiquetas-rfid"]`.
 *
 * Ningún 4xx se reintenta solo (`retryUnlessClientError`, EC-1101): repetir la
 * petición da la misma respuesta. Red, 5xx, 408 y 429 conservan el reintento
 * global, y el diálogo ofrece "Reintentar" con el mismo criterio
 * (`isRetryableLoadError`).
 */
export const useRfidLabelDetail = (id: number, open: boolean) => {
  const { data, isLoading, isFetching, isInitialError, isDefinitiveError, error, refetch } =
    useGuardedQuery<EtiquetaRFID>(
      {
        queryKey: rfidLabelDetailQueryKey(id),
        queryFn: () => getEtiquetaRFID(id),
        enabled: open && id > 0,
        retry: retryUnlessClientError,
      },
      {
        toastId: "etiqueta-rfid-detail-refetch-error",
        errorMessage: "No se pudo actualizar la impresión. Mostrando datos anteriores.",
        isDefinitiveError: isNotFoundError,
      },
    );
  return { data, isLoading, isFetching, isInitialError, isNotFound: isDefinitiveError, error, refetch };
};
