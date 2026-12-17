import { mutationOptions, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { PRE_ORDERS_KEY } from "@/src/features/pre-orders/constants/preOrdersQueryKeys";
import { confirmPurchaseOrder } from "../services/actions";
import { invalidateReceiptOrderOptions } from "../utils/invalidateReceiptOrderOptions";
import { writePurchaseOrderStatus } from "../utils/purchaseOrderStatusCache";
import { purchaseOrderReceiptKpisQueryKey } from "@/src/features/purchase-order-receipts/hooks/usePurchaseOrderReceiptKpis";
import toast from "react-hot-toast";
import { toastDrfError } from "@/src/utils/toastDrfError";

/**
 * Confirma (autoriza) una orden de compra: `POST /compras/ordenes/{id}/aceptar/`.
 *
 * En el éxito, la fila se escribe con la respuesta ANTES de invalidar: si ese
 * refetch falla, el listado conserva lo cargado y la orden seguiría ofreciendo
 * "Confirmar" (EC-927), en el listado y en el detalle. SOLO `estatus`,
 * `estatus_label`, `folio` y `fecha_autorizacion`: esta respuesta no filtra
 * importes por rol y trae el progreso en `null`.
 *
 * En el error también se invalida el listado: un 400 como
 * `{ "estatus": "La orden ya no puede aceptarse." }` dice que la fila en
 * caché está vieja, y sin refetch seguiría ofreciendo la acción.
 *
 * Con necesidades de pre-órdenes en la OC, el backend solo agrega el evento
 * `oc_autorizada` a su historial: se relee `["pre-orders"]` (el historial
 * cuelga de ese prefijo), no las necesidades ni la disponibilidad, que no
 * cambian (EC-1139).
 */
/**
 * Clave de la mutación: el "en vuelo" por fila (`usePendingRecordIds` en
 * `PurchaseOrderView`) la lee de la `MutationCache`, así que sobrevive a que
 * la celda del folio se desmonte al ordenar, paginar o filtrar.
 */
export const confirmPurchaseOrderMutationKey = ["confirm-purchase-order"] as const;

export const confirmPurchaseOrderMutationOptions = (queryClient: QueryClient) =>
  mutationOptions({
    mutationKey: confirmPurchaseOrderMutationKey,
    mutationFn: (ordenCompraId: number) => confirmPurchaseOrder(ordenCompraId),
    onSuccess: async (response) => {
      // Best-effort: sin `orden_compra` (otra forma de respuesta) no se escribe
      // nada y el éxito sigue su curso (`writePurchaseOrderStatus`).
      await writePurchaseOrderStatus(queryClient, response?.orden_compra, [
        "estatus",
        "estatus_label",
        "folio",
        "fecha_autorizacion",
      ]);
      queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
      queryClient.invalidateQueries({
        queryKey: ["purchase-order-onboarding"],
      });
      // Confirmada = autorizada = recibible: debe aparecer en el alta de recepción.
      invalidateReceiptOrderOptions(queryClient);
      // Autorizada entra al cumplimiento de cantidad de Recepciones.
      queryClient.invalidateQueries({ queryKey: purchaseOrderReceiptKpisQueryKey });
      // Historial de las pre-órdenes con necesidades en la OC (`oc_autorizada`).
      queryClient.invalidateQueries({ queryKey: PRE_ORDERS_KEY });
      toast.success("Orden de compra confirmada correctamente");
    },
    onError: (error) => {
      toastDrfError(error, "Error al confirmar la orden de compra");
      queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
    },
  });

/** Hook de `confirmPurchaseOrderMutationOptions` (ahí el detalle). */
export const useConfirmPurchaseOrder = () => {
  const queryClient = useQueryClient();
  return useMutation(confirmPurchaseOrderMutationOptions(queryClient));
};
