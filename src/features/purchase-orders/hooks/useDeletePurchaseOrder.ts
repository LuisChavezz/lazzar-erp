import { useMutation, useQueryClient } from "@tanstack/react-query";
import { deletePurchaseOrder } from "../services/actions";
import toast from "react-hot-toast";
import { toastDrfError } from "@/src/utils/toastDrfError";

/**
 * Clave de la mutación: el candado por fila (`isRecordMutating`) la lee de la
 * `MutationCache` para que un doble clic no mande dos `DELETE` (EC-1087).
 */
export const deletePurchaseOrderMutationKey = ["delete-purchase-order"] as const;

export const useDeletePurchaseOrder = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: deletePurchaseOrderMutationKey,
    mutationFn: (pk: number) => deletePurchaseOrder(pk),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
      toast.success("Orden de compra eliminada correctamente");
    },
    onError: (error) => toastDrfError(error, "Error al eliminar la orden de compra"),
  });
};
