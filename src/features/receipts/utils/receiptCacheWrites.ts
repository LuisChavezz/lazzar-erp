import type { QueryClient } from "@tanstack/react-query";
import { PURCHASE_ORDER_RECEIPTS_KEY } from "@/src/features/purchase-order-receipts/hooks/usePurchaseOrderReceiptsTable";
import { mergeCachedRecord, patchCachedRowById, pickPresentFields } from "@/src/utils/cachedRows";
import { getReceiptEstatusLabel } from "../constants/receiptStatus";
import { RECEIPTS_KEY } from "../constants/receiptsTables";
import { receiptDetailQueryKey } from "../hooks/useReceiptDetail";
import type { Receipt } from "../interfaces/receipt.interface";
import type { CancelledReceipt } from "../services/actions";

/** Lo que cambia al cancelar y trae la respuesta (`RecepcionSerializer`). */
const CANCEL_FIELDS = [
  "estatus",
  "motivo_cancelacion",
  "fecha_cancelacion",
  "cancelado_por",
  "cancelado_por_nombre",
] as const satisfies readonly (keyof Receipt & keyof CancelledReceipt)[];

/**
 * Escribe en caché la recepción cancelada ANTES de invalidar (EC-927): en cada
 * lista de WMS, Calidad y Compras que la contenga, y en su detalle si está en
 * caché. Solo los campos de la cancelación: la respuesta no trae los
 * calculados de la fila (piezas, pedidos…) ni `puede_cancelar`.
 *
 * Best-effort, como `cachedRows`: otra respuesta no escribe y nada lanza.
 */
export const writeCancelledReceipt = async (
  queryClient: QueryClient,
  receiptId: number,
  result: CancelledReceipt,
) => {
  if (result?.id !== receiptId) return;
  const fields = pickPresentFields<Receipt>(result, CANCEL_FIELDS);
  if (Object.keys(fields).length === 0) return;

  for (const queryKey of [RECEIPTS_KEY, PURCHASE_ORDER_RECEIPTS_KEY]) {
    await patchCachedRowById<Receipt>(queryClient, queryKey, receiptId, (row) => ({ ...row, ...fields }));
  }
  await mergeCachedRecord(queryClient, receiptDetailQueryKey(receiptId), receiptId, {
    ...fields,
    ...(fields.estatus !== undefined && { estatus_label: getReceiptEstatusLabel(fields.estatus) }),
  });
};
