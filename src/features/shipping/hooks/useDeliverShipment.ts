import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import { AxiosError } from "axios";
import toast from "react-hot-toast";
import { DOCUMENT_AUDIT_QUERY_KEY } from "@/src/features/document-audit/hooks/useDocumentAuditList";
import { pedidoDocumentosQueryKey } from "@/src/features/orders/hooks/usePedidoDocumentos";
import { writeDespachoToPedidoDocumentos } from "@/src/features/orders/utils/orderDespachoCancel";
import {
  forbiddenDetailMessage,
  handleDrfWriteError,
  isForbiddenError,
  isNotFoundError,
} from "@/src/utils/drfWriteErrors";
import { firstDrfMessage } from "@/src/utils/firstDrfMessage";
import { hasPermission } from "@/src/utils/permissions";
import { SHIPMENTS_KEY, shipmentDetailQueryKey } from "../constants/shipmentQueryKeys";
import { deliverShipment } from "../services/actions";
import type { DeliverShipmentPayload, Shipment } from "../interfaces/shipping.interface";
import type { DeliverShipmentFormField } from "../schemas/shipment-delivery.schema";
import { writeShipmentResult } from "../utils/shipmentCacheWrites";

/** Permiso con que el backend deja registrar la entrega (el mismo del alta). */
export const SHIPMENT_DELIVER_PERMISSION = "C-WMS-ENVIO";

/** ¿Se ofrece "Entregar"? Con `C-WMS-ENVIO` (`hasPermission` ya deja pasar al rol "admin"). */
export const useCanDeliverShipments = (): boolean => {
  const { data: session } = useSession();
  return hasPermission(SHIPMENT_DELIVER_PERMISSION, session?.user);
};

/** Candado por despacho: frena el doble envío. */
export const deliverShipmentMutationKey = (shipmentId: number) => ["entregar-despacho", shipmentId] as const;

const DELIVER_FALLBACK = "No se pudo registrar la entrega.";
const DELIVER_FORBIDDEN_MESSAGE = "No tienes permiso para registrar entregas.";
const DELIVER_NOT_FOUND_MESSAGE = "Este envío ya no existe o ya no tienes acceso a él.";

/**
 * Campos del backend que el formulario pinta bajo un input: `fecha_entrega` va
 * bajo la hora (es el momento completo) y `recibio` bajo su campo.
 */
const SERVER_FIELD_TO_FORM: Record<string, DeliverShipmentFormField> = {
  fecha_entrega: "hora",
  recibio: "recibio",
};

/**
 * Mensaje de un error de `entregar/` para el banner del diálogo, o `null` si
 * todo quedó bajo sus campos. Los textos del backend van tal cual.
 * - `403` (sin `C-WMS-ENVIO`): su `detail` o un mensaje fijo.
 * - `400` solo de campos (`fecha_entrega` inválida o futura, `recibio`): bajo el
 *   input, sin banner.
 * - Cualquier otro (red, 5xx): banner.
 * El `404` y el `400 {"despacho"}` no pasan por aquí: los avisa el hook con un
 * toast y el diálogo cierra.
 */
export function parseDeliverShipmentError(
  error: unknown,
  setFieldError: (field: DeliverShipmentFormField, message: string) => void,
): string | null {
  if (isForbiddenError(error)) {
    return forbiddenDetailMessage(error) ?? DELIVER_FORBIDDEN_MESSAGE;
  }
  const data = error instanceof AxiosError && error.response?.status === 400 ? error.response.data : undefined;
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const entries = Object.entries(data as Record<string, unknown>).filter(([, value]) => firstDrfMessage(value));
    if (entries.length > 0 && entries.every(([key]) => Object.hasOwn(SERVER_FIELD_TO_FORM, key))) {
      entries.forEach(([key, value]) => setFieldError(SERVER_FIELD_TO_FORM[key], firstDrfMessage(value) ?? ""));
      return null;
    }
  }
  return handleDrfWriteError(error, DELIVER_FALLBACK, [] as const);
}

/** Mensaje de un `400 {"despacho"}` (cancelado o ya entregado), o `undefined`. */
const despachoRejectionMessage = (error: unknown): string | undefined => {
  if (!(error instanceof AxiosError) || error.response?.status !== 400) return undefined;
  const data = error.response.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return undefined;
  return firstDrfMessage((data as Record<string, unknown>).despacho);
};

/**
 * ¿El backend dice que el despacho ya no admite la entrega? (`400 {"despacho"}`:
 * cancelado o ya entregado en otro lado). Reintentar no sirve: el diálogo se
 * cierra y el hook avisa con el mensaje tal cual, como las llaves de bloqueo de
 * las cancelaciones de WMS.
 */
export const isDeliverDespachoRejection = (error: unknown): boolean =>
  despachoRejectionMessage(error) !== undefined;

/**
 * Lo que la respuesta de una entrega escribe en caché ANTES de invalidar
 * (EC-927): solo `fecha_entrega` en las filas del listado, el detalle completo
 * (`writeShipmentResult`) y la fila de los documentos del pedido, si están en
 * caché. Es el equivalente de `shipmentCancelAction.applyResult`.
 */
export const applyShipmentDeliveryResult = async (
  queryClient: QueryClient,
  shipmentId: number,
  shipment: Shipment,
) => {
  await writeShipmentResult(queryClient, shipmentId, shipment, ["fecha_entrega"]);
  if (typeof shipment.pedido === "number") {
    await writeDespachoToPedidoDocumentos(queryClient, shipment.pedido, shipment);
  }
};

/** El listado, el detalle de ese envío y la bitácora (`ENTREGAR` queda registrado). */
export const invalidateAfterShipmentDelivery = (queryClient: QueryClient, shipmentId: number) => {
  void queryClient.invalidateQueries({ queryKey: SHIPMENTS_KEY });
  void queryClient.invalidateQueries({ queryKey: shipmentDetailQueryKey(shipmentId), exact: true });
  void queryClient.invalidateQueries({ queryKey: DOCUMENT_AUDIT_QUERY_KEY });
};

/**
 * `POST /wms/despachos/{id}/entregar/` para UN despacho. La respuesta es el
 * `DespachoSerializer`, la forma del detalle: ANTES de invalidar la escribe en
 * caché (`applyShipmentDeliveryResult`), para que ni el detalle ni la hoja
 * Documentos sigan ofreciendo "Cancelar" si la relectura falla. Entregar no mueve inventario ni toca packing, picking o pedido.
 *
 * Errores: `404` avisa con un toast y relee (el envío ya no está); `400
 * {"despacho"}` avisa con su mensaje tal cual y relee para que la acción deje de
 * ofrecerse (en los dos el diálogo se cierra). El diálogo pinta el resto
 * (`parseDeliverShipmentError`).
 */
export const useDeliverShipment = (shipmentId: number) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: deliverShipmentMutationKey(shipmentId),
    mutationFn: (payload: DeliverShipmentPayload) => deliverShipment({ id: shipmentId, payload }),
    onSuccess: async (shipment: Shipment) => {
      await applyShipmentDeliveryResult(queryClient, shipmentId, shipment);
      if (typeof shipment.pedido === "number") {
        void queryClient.invalidateQueries({ queryKey: pedidoDocumentosQueryKey(shipment.pedido), exact: true });
      }
      invalidateAfterShipmentDelivery(queryClient, shipmentId);
      toast.success(
        shipment.recibio ? `Entrega registrada: recibió ${shipment.recibio}` : "Entrega registrada",
      );
    },
    onError: (error) => {
      if (isNotFoundError(error)) {
        toast.error(DELIVER_NOT_FOUND_MESSAGE);
        invalidateAfterShipmentDelivery(queryClient, shipmentId);
        return;
      }
      const despachoMessage = despachoRejectionMessage(error);
      if (despachoMessage) {
        toast.error(despachoMessage);
        invalidateAfterShipmentDelivery(queryClient, shipmentId);
      }
    },
  });
};
