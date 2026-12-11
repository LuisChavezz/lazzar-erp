"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ConfirmDialog } from "@/src/components/ConfirmDialog";
import { useDialogSession } from "@/src/hooks/useDialogSession";
import { useIsRecordMutating } from "@/src/hooks/useIsRecordMutating";
import { isRecordMutating } from "@/src/utils/mutationRecordId";
import { deletePurchaseOrderMutationKey, useDeletePurchaseOrder } from "../hooks/useDeletePurchaseOrder";
import type { PurchaseOrder } from "../interfaces/purchase-order.interface";

/**
 * Confirmación de "Eliminar" una orden de compra, montada UNA vez en la vista
 * (`PurchaseOrderView`) y no en la celda del folio: la celda se desmonta al
 * ordenar, paginar o releer el listado, y con la petición en curso el diálogo
 * (que sigue abierto con `busy`) desaparecía y perdía su cierre (EC-1087).
 *
 * La orden se toma al ABRIR (`useDialogSession`). Sigue abierto hasta que el
 * backend responde (`closeOnConfirm={false}`) y el candado síncrono
 * (`isRecordMutating`) evita que un doble clic mande dos `DELETE`.
 */
export function PurchaseOrderDeleteDialog({
  order,
  onClose,
}: {
  /** La orden a eliminar; `null` lo cierra. */
  order: PurchaseOrder | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const session = useDialogSession(order !== null, order);
  const target = session.snapshot;
  const { mutate: deleteOrder } = useDeletePurchaseOrder();
  const isDeleting = useIsRecordMutating(deletePurchaseOrderMutationKey, target?.id ?? null);

  if (!target) return null;
  const label = target.folio ?? `#${target.id}`;

  return (
    <ConfirmDialog
      key={session.id}
      open={order !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title="Eliminar Orden de Compra"
      description={`¿Estás seguro de que deseas eliminar la orden de compra ${label}? Esta acción no se puede deshacer.`}
      confirmText={isDeleting ? "Eliminando..." : "Eliminar"}
      // "Volver" y no el "Cancelar" por defecto: "Cancelar" es también una
      // acción del menú de la fila (anular la orden).
      cancelText="Volver"
      confirmColor="red"
      closeOnConfirm={false}
      busy={isDeleting}
      onConfirm={() => {
        if (isRecordMutating(queryClient, [deletePurchaseOrderMutationKey], target.id)) return;
        deleteOrder(target.id, { onSettled: onClose });
      }}
    />
  );
}
