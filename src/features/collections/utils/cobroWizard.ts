import type { CuentaPorCobrar } from "@/src/features/accounts-receivable/interfaces/accounts-receivable.interface";
import { getCxcSelectionBlockReason } from "./cxcCobroEligibility";

/**
 * Motivo por el que una CxC no se puede elegir en el Paso 1 del alta de cobro,
 * o `null`. Primero el del CFDI de su factura (cancelado o en cancelación,
 * EC-928, como hoy); luego la moneda: una CxC sin moneda (`moneda_id: null`,
 * la de una factura de otra empresa) no coincide con ninguna cuenta, y la
 * primera CxC elegida fija la del cobro por ID (nucleo-erp#1549): un cobro no
 * mezcla divisas.
 */
export const getCobroStepCxcBlockReason = (
  cuenta: CuentaPorCobrar,
  lock: Pick<CuentaPorCobrar, "moneda_id" | "moneda_codigo"> | null,
): string | null => {
  const cfdi = getCxcSelectionBlockReason(cuenta);
  if (cfdi) return cfdi;
  if (cuenta.moneda_id === null) {
    return "La factura no tiene moneda: no se puede cobrar en una cuenta bancaria.";
  }
  if (lock && cuenta.moneda_id !== lock.moneda_id) {
    if (!lock.moneda_codigo) return "Está en otra moneda que el cobro: regístrala en otro cobro.";
    const own = cuenta.moneda_codigo ? `Está en ${cuenta.moneda_codigo}` : "Está en otra moneda";
    return `${own} y el cobro ya quedó en ${lock.moneda_codigo}: regístrala en otro cobro.`;
  }
  return null;
};
