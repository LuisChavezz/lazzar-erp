import type { CuentaPorPagar } from "@/src/features/accounts-payable/interfaces/accounts-payable.interface";
import {
  getSucursalLockReason,
  type ConSucursalId,
  type SucursalLock,
} from "@/src/features/branches/utils/sucursalLock";

/**
 * Moneda (id) a la que el Paso 1 fijó el pago: la de la PRIMERA CxP elegida.
 * `undefined` sin elección (sin candado). Se compara por id, como el backend
 * (nucleo-erp#1549): `Moneda.codigo_iso` no es único.
 */
export const paymentCurrencyLock = (
  selected: readonly Pick<CuentaPorPagar, "moneda_id">[],
): number | null | undefined => (selected.length === 0 ? undefined : selected[0].moneda_id);

/**
 * Motivo por el que una CxP no se puede elegir en el Paso 1, o `null`:
 *  - su factura no tiene moneda: ninguna cuenta bancaria coincide con ella;
 *  - ya hay una CxP elegida en otra moneda: un pago no mezcla divisas;
 *  - ya hay una CxP elegida de otra sucursal (`sucursalLock`, el de la primera
 *    elegida): un pago es de una sola (EC-874, `getSucursalLockReason`).
 */
export const getPaymentCxpBlockReason = (
  cuenta: Pick<CuentaPorPagar, "moneda_id" | "moneda_codigo"> & ConSucursalId,
  lock: number | null | undefined,
  lockCodigo: string | null | undefined,
  sucursalLock: SucursalLock | null = null,
): string | null => {
  if (cuenta.moneda_id === null) {
    return "La factura no tiene moneda: no se puede pagar desde una cuenta bancaria.";
  }
  if (lock !== undefined && cuenta.moneda_id !== lock) {
    // Sin el código del candado no se nombra la moneda de la fila: "Está en USD
    // que el pago" no dice nada.
    if (!lockCodigo) return "Está en otra moneda que el pago: regístrala en otro pago.";
    const own = cuenta.moneda_codigo ? `Está en ${cuenta.moneda_codigo}` : "Está en otra moneda";
    return `${own} y el pago ya quedó en ${lockCodigo}: regístrala en otro pago.`;
  }
  return getSucursalLockReason(cuenta, sucursalLock, "pago");
};
