"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ConfirmDialog } from "@/src/components/ConfirmDialog";
import { isRecordMutating } from "@/src/utils/mutationRecordId";
import {
  confirmPurchaseOrderMutationKey,
  useConfirmPurchaseOrder,
} from "../hooks/useConfirmPurchaseOrder";

interface PurchaseOrderConfirmDialogProps {
  orderId: number;
  /** Cómo se nombra la orden en el texto (`folio`, o `#id` sin folio). */
  orderLabel: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Confirmación de ESTA orden en vuelo (`usePendingRecordIds`, sobrevive a remontajes). */
  isPending: boolean;
}

/**
 * Confirmación de "Confirmar" (`POST /compras/ordenes/{id}/aceptar/`), la misma
 * desde el menú de la fila del listado y desde la cabecera del detalle. El hook
 * escribe el estatus en la fila y en el detalle cacheados e invalida
 * `["purchase-orders"]` (que incluye el detalle); su 400 sale por
 * `toastDrfError`.
 */
export function PurchaseOrderConfirmDialog({
  orderId,
  orderLabel,
  open,
  onOpenChange,
  isPending,
}: PurchaseOrderConfirmDialogProps) {
  const queryClient = useQueryClient();
  const { mutate: confirmOrder } = useConfirmPurchaseOrder();

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Confirmar Orden de Compra"
      description={`¿Estás seguro de que deseas confirmar la orden de compra ${orderLabel}? Esta acción no se puede deshacer.`}
      confirmText={isPending ? "Confirmando..." : "Confirmar"}
      confirmColor="blue"
      onConfirm={() => {
        // Candado síncrono: el diálogo pudo abrirse antes de que otra
        // instancia (otra celda, o el detalle) lanzara la misma confirmación.
        if (!isRecordMutating(queryClient, [confirmPurchaseOrderMutationKey], orderId)) {
          confirmOrder(orderId);
        }
        onOpenChange(false);
      }}
    />
  );
}
