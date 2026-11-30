import type { QueryClient } from "@tanstack/react-query";
import { patchCachedRowById, pickPresentFields } from "@/src/utils/cachedRows";
import { SHIPMENTS_KEY, shipmentDetailQueryKey } from "../constants/shipmentQueryKeys";
import type { Shipment, ShipmentListItem } from "../interfaces/shipping.interface";

/**
 * Escribe en caché la respuesta de cancelar o entregar un envío ANTES de
 * invalidar (EC-927). La respuesta es el `DespachoSerializer`, la forma del
 * DETALLE:
 * - en cada fila del listado (forma ligera) solo escribe `rowFields`, lo que
 *   cambió la acción: la respuesta no trae `piezas`, `lineas` ni `cajas`, y
 *   reemplazar la fila las borraría;
 * - el detalle por id (`["shipment-detail", id]`) lo reemplaza completo, aunque
 *   no estuviera en caché (al cancelar desde Documentos del pedido).
 *
 * Best-effort como `cachedRows`: otra forma de respuesta no escribe y nada lanza.
 */
export const writeShipmentResult = async (
  queryClient: QueryClient,
  shipmentId: number,
  shipment: Shipment,
  rowFields: readonly (keyof ShipmentListItem & keyof Shipment)[],
) => {
  if (shipment?.id !== shipmentId) return;
  const fields = pickPresentFields<ShipmentListItem>(shipment, rowFields);
  if (Object.keys(fields).length > 0) {
    await patchCachedRowById<ShipmentListItem>(queryClient, SHIPMENTS_KEY, shipmentId, (row) => ({
      ...row,
      ...fields,
    }));
  }
  if (!Array.isArray(shipment.despacho_detalle)) return;
  try {
    const queryKey = shipmentDetailQueryKey(shipmentId);
    await queryClient.cancelQueries({ queryKey, exact: true });
    queryClient.setQueryData<Shipment>(queryKey, shipment);
  } catch (error) {
    console.error("No se pudo escribir el detalle del envío en la caché", error);
  }
};
