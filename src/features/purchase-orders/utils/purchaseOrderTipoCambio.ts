import { formatInvoiceTipoCambio } from "@/src/features/invoicing/utils/invoiceCurrency";
import { requiresTipoCambio } from "@/src/utils/tipoCambio";
import type { PurchaseOrder } from "../interfaces/purchase-order.interface";

/**
 * Texto del "Tipo de cambio" de una OC para su detalle (EC-1091), o `null` en
 * MXN, donde no se muestra: "18.25 MXN por USD", en forma canónica con al
 * menos 2 decimales y sin perder ninguno de los 6 capturados. "Sin capturar"
 * si una orden en otra moneda no lo tiene (guardada antes de #809).
 */
export const purchaseOrderTipoCambioLabel = (
  order: Pick<PurchaseOrder, "moneda_codigo" | "tipo_cambio">,
): string | null => {
  const codigo = (order.moneda_codigo ?? "").trim().toUpperCase();
  if (!codigo || !requiresTipoCambio(codigo)) return null;
  return order.tipo_cambio
    ? `${formatInvoiceTipoCambio(order.tipo_cambio)} MXN por ${codigo}`
    : "Sin capturar";
};
