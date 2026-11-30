import type { WmsCancelDialogContent } from "@/src/features/wms-cancellations/components/WmsCancelDialog";
import type { WmsCancelAction } from "@/src/features/wms-cancellations/hooks/useWmsCancelMutation";
import { cancelShipment } from "../services/actions";
import type { Shipment } from "../interfaces/shipping.interface";
import { writeShipmentResult } from "./shipmentCacheWrites";

/** ¿El despacho está cancelado? (`estado`, #1348). */
export const isShipmentCancelled = (shipment: Pick<Shipment, "estado">): boolean =>
  shipment.estado === "CANCELADO";

/** Candado por despacho. */
export const cancelShipmentMutationKey = (shipmentId: number) => ["cancelar-despacho", shipmentId] as const;

/**
 * Cancelar un despacho (EC-945). De cada fila del listado solo escribe
 * `estado`; la respuesta completa va al detalle por id, que es lo que muestra
 * `ShippingDetailDialog` (`writeShipmentResult`).
 */
export const shipmentCancelAction = (shipmentId: number): WmsCancelAction<Shipment> => ({
  mutationKey: cancelShipmentMutationKey(shipmentId),
  run: (motivo) => cancelShipment({ id: shipmentId, motivo }),
  applyResult: (queryClient, shipment) => writeShipmentResult(queryClient, shipmentId, shipment, ["estado"]),
  successMessage: () => "Envío cancelado: sus piezas regresaron al almacén",
  fallbackErrorMessage: "Error al cancelar el envío",
});

/**
 * Texto del diálogo de "Cancelar envío". Dice que las piezas regresan al
 * almacén. Solo se ofrece en un envío sin entrega registrada: uno entregado ya
 * no se cancela (nucleo-erp #1361 responde 400, es una devolución), así que el
 * texto advierte del caso que el sistema no ve, una entrega que no se registró.
 */
export const shipmentCancelDialogContent = (
  shipment: Pick<Shipment, "id" | "packing_folio">,
): WmsCancelDialogContent<Shipment> => ({
  action: shipmentCancelAction(shipment.id),
  title: "Cancelar envío",
  description: `El envío del embarque ${shipment.packing_folio || `#${shipment.id}`} quedará cancelado y sus piezas regresarán al almacén del que salieron; el embarque volverá a quedar por enviar. Si la mercancía ya llegó al cliente aunque no se haya registrado la entrega, no lo canceles: eso es una devolución.`,
  submitLabel: "Cancelar envío",
  pendingLabel: "Cancelando…",
  motivoPlaceholder: "Explica por qué se cancela el envío",
});
