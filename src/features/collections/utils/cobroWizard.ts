import type { CuentaPorCobrar } from "@/src/features/accounts-receivable/interfaces/accounts-receivable.interface";
import { getCxcSelectionBlockReason } from "./cxcCobroEligibility";

/**
 * Motivo por el que una CxC no se puede elegir en el Paso 1 del alta de cobro,
 * o `null`. Primero el del CFDI de su factura (cancelado o en cancelación,
 * EC-928, como hoy); luego la moneda: la primera CxC elegida fija la del cobro
 * por ID (nucleo-erp#1549), y un cobro no mezcla divisas.
 */
export const getCobroStepCxcBlockReason = (
  cuenta: CuentaPorCobrar,
  lock: Pick<CuentaPorCobrar, "moneda_id" | "moneda_codigo"> | null,
): string | null => {
  const cfdi = getCxcSelectionBlockReason(cuenta);
  if (cfdi) return cfdi;
  if (lock && cuenta.moneda_id !== lock.moneda_id) {
    const own = cuenta.moneda_codigo ? `Está en ${cuenta.moneda_codigo}` : "Está en otra moneda";
    const fixed = lock.moneda_codigo ? ` y el cobro ya quedó en ${lock.moneda_codigo}` : " que el cobro";
    return `${own}${fixed}: regístrala en otro cobro.`;
  }
  return null;
};
