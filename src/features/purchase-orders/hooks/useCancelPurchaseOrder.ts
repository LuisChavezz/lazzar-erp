import { mutationOptions, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { drfFieldMessage, firstDrfFieldMessage } from "@/src/utils/firstDrfFieldMessage";
import { invalidatePreOrderSync } from "@/src/features/pre-orders/hooks/invalidatePreOrderSync";
import { cancelPurchaseOrder } from "../services/actions";
import { writePurchaseOrderStatus } from "../utils/purchaseOrderStatusCache";
import { invalidateReceiptOrderOptions } from "../utils/invalidateReceiptOrderOptions";
import { purchaseOrderReceiptKpisQueryKey } from "@/src/features/purchase-order-receipts/hooks/usePurchaseOrderReceiptKpis";

interface UseCancelPurchaseOrderOptions {
  /**
   * Si se pasa, un error del backend sobre `motivo_cancelacion` (p. ej.
   * `{ "motivo_cancelacion": "El motivo de cancelación es requerido." }`) se
   * entrega aquí EN VEZ de notificarse con toast, para que el formulario lo
   * pinte bajo su campo. Sin esta opción, todo error sale en toast.
   * Mismo patrón que `setError` en `useCreateSupplier`.
   */
  onReasonError?: (message: string) => void;
}

/**
 * Cancela una orden de compra (`POST /compras/ordenes/{id}/cancelar/`).
 *
 * Invalida `["purchase-orders"]` (por prefijo también el detalle
 * `["purchase-orders", id]`) al TERMINAR, con éxito o con error: un 400 como
 * `{ "estatus": "La orden ya no puede cancelarse." }` significa que la fila en
 * caché está vieja (p. ej. se canceló en otra pestaña), y sin refetch seguiría
 * ofreciendo acciones que el backend ya rechaza. El onboarding de OC solo
 * cambia si la cancelación ocurrió. La orden cancelada NO desaparece: vuelve
 * en el listado con estatus 6.
 *
 * Errores: salen en toast con el mensaje del backend (`firstDrfFieldMessage`,
 * con `extractErrorMessage` de respaldo), salvo el de `motivo_cancelacion`
 * cuando el llamador pasa `onReasonError`.
 *
 * Al cancelar, el backend regresa las necesidades de la OC a Pendiente (o las
 * cancela si su pre-orden ya se cerró, `liberar_necesidades_oc`) y la respuesta
 * no lo dice: `invalidatePreOrderSync` relee pre-órdenes, necesidades y los
 * conteos del menú lateral (EC-1139).
 */
export const cancelPurchaseOrderMutationOptions = (
  queryClient: QueryClient,
  { onReasonError }: UseCancelPurchaseOrderOptions = {},
) =>
  mutationOptions({
    mutationFn: cancelPurchaseOrder,
    onSuccess: async (response) => {
      // La fila y el detalle se escriben con lo que respondió la acción ANTES
      // de invalidar: si ese refetch falla, el listado conserva lo cargado y la
      // orden ya cancelada seguiría ofreciendo "Cancelar" (EC-927). SOLO los
      // campos de la cancelación: la respuesta trae el progreso en `null`.
      await writePurchaseOrderStatus(queryClient, response, [
        "estatus",
        "estatus_label",
        "motivo_cancelacion",
      ]);
      queryClient.invalidateQueries({
        queryKey: ["purchase-order-onboarding"],
      });
      // Una autorizada cancelada deja de ser recibible.
      invalidateReceiptOrderOptions(queryClient);
      // Cancelar una autorizada la saca del cumplimiento de cantidad de Recepciones.
      queryClient.invalidateQueries({ queryKey: purchaseOrderReceiptKpisQueryKey });
      // Sus necesidades vuelven a Pendiente: pre-órdenes, necesidades y badge.
      void invalidatePreOrderSync(queryClient);
      toast.success("Orden de compra cancelada correctamente");
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
    },
    onError: (error) => {
      // El 400 de `estatus` (la misma señal con que `PurchaseOrderCancelDialog`
      // se cierra) dice que la OC ya cambió en otra parte, p. ej. se canceló y
      // sus necesidades volvieron a Pendiente: también se releen (EC-1139).
      if (drfFieldMessage(error, "estatus")) void invalidatePreOrderSync(queryClient);
      const reasonMessage = drfFieldMessage(error, "motivo_cancelacion");
      if (reasonMessage && onReasonError) {
        onReasonError(reasonMessage);
        return;
      }
      toast.error(
        firstDrfFieldMessage(error) ??
          extractErrorMessage(error, "Error al cancelar la orden de compra"),
      );
    },
  });

/** Hook de `cancelPurchaseOrderMutationOptions` (ahí el detalle). */
export const useCancelPurchaseOrder = (options: UseCancelPurchaseOrderOptions = {}) => {
  const queryClient = useQueryClient();
  return useMutation(cancelPurchaseOrderMutationOptions(queryClient, options));
};
