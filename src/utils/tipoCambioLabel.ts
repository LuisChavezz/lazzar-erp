import { formatInvoiceTipoCambio } from "@/src/features/invoicing/utils/invoiceCurrency";
import { requiresTipoCambio } from "./tipoCambio";

/**
 * Texto del "Tipo de cambio" de un documento para su detalle: "18.25 MXN por
 * USD", en forma canónica con al menos 2 decimales y sin perder ninguno de los 6
 * capturados; "Sin capturar" si está en otra moneda y no lo tiene. `null` en MXN
 * o sin moneda: no se muestra.
 */
export const tipoCambioLabel = (
  monedaCodigo: string | null | undefined,
  tipoCambio: string | null | undefined,
): string | null => {
  const codigo = (monedaCodigo ?? "").trim().toUpperCase();
  if (!codigo || !requiresTipoCambio(codigo)) return null;
  return tipoCambio ? `${formatInvoiceTipoCambio(tipoCambio)} MXN por ${codigo}` : "Sin capturar";
};
