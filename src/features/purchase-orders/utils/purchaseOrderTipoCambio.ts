import { formatInvoiceTipoCambio } from "@/src/features/invoicing/utils/invoiceCurrency";
import { requiresTipoCambio } from "@/src/utils/tipoCambio";
import type { PurchaseOrder } from "../interfaces/purchase-order.interface";

/**
 * ¿La OC en esta moneda lleva tipo de cambio? Regla del backend
 * (`_aplicar_tipo_cambio`, #809): `(codigo or "MXN").upper() == "MXN"`, así que
 * un código vacío o `null` cuenta como MXN: no se pide, no se envía (el backend
 * lo guardaría `null`) y no se muestra. Difiere a propósito de
 * `requiresTipoCambio`, que en cobros y facturas trata el vacío como otra
 * moneda; es la única regla de la OC (schemas, campo, body y detalle).
 */
export const purchaseOrderRequiresTipoCambio = (monedaCodigo: string | null | undefined): boolean =>
  !!monedaCodigo?.trim() && requiresTipoCambio(monedaCodigo);

/**
 * Texto del "Tipo de cambio" de una OC para su detalle (EC-1091), o `null` en
 * MXN, donde no se muestra: "18.25 MXN por USD", en forma canónica con al
 * menos 2 decimales y sin perder ninguno de los 6 capturados. "Sin capturar"
 * si una orden en otra moneda no lo tiene (guardada antes de #809).
 */
export const purchaseOrderTipoCambioLabel = (
  order: Pick<PurchaseOrder, "moneda_codigo" | "tipo_cambio">,
): string | null => {
  if (!purchaseOrderRequiresTipoCambio(order.moneda_codigo)) return null;
  const codigo = (order.moneda_codigo ?? "").trim().toUpperCase();
  return order.tipo_cambio
    ? `${formatInvoiceTipoCambio(order.tipo_cambio)} MXN por ${codigo}`
    : "Sin capturar";
};
