import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { isNotFoundOrForbiddenError } from "@/src/utils/drfWriteErrors";
import { shipmentDetailQueryKey } from "../constants/shipmentQueryKeys";
import { getShipmentDetail } from "../services/actions";
import type { Shipment } from "../interfaces/shipping.interface";

/**
 * Detalle de UN envío (`GET /wms/despachos/{id}/`): los renglones, la sucursal,
 * la entrega y la cancelación, que la fila ligera del listado no trae.
 *
 * `open`: el diálogo siempre está montado, así que la consulta se apaga al
 * cerrarlo (como `useRfidLabelDetail`). Apagada conserva lo cargado —el
 * contenido no se vacía durante la animación de cierre— y no se relee cuando
 * otra acción invalida el detalle; queda vieja y se relee al reabrir.
 *
 * Un refetch fallido CONSERVA el envío (solo toast): el detalle abierto y sus
 * acciones no se cambian por un error. El 404 (no existe o fuera de alcance) y
 * el 403 son definitivos: no se reintentan ni conservan datos.
 */
export const useShipmentDetail = (id: number | null, open: boolean) => {
  const { data, isFetching, isInitialError, isDefinitiveError, error, refetch } = useGuardedQuery<Shipment>(
    {
      queryKey: shipmentDetailQueryKey(id),
      queryFn: () => getShipmentDetail(id as number),
      enabled: open && id !== null && id > 0,
    },
    {
      toastId: "shipment-detail-refetch-error",
      errorMessage: "No se pudo actualizar el envío. Se muestran los datos anteriores.",
      isDefinitiveError: isNotFoundOrForbiddenError,
    },
  );

  return { shipment: data, isFetching, isInitialError, isUnavailable: isDefinitiveError, error, refetch };
};
