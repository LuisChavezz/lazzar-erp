import type { CuentaPorCobrar } from "@/src/features/accounts-receivable/interfaces/accounts-receivable.interface";
import {
  getSucursalLockReason,
  sucursalLockFrom,
  type ConSucursalId,
  type SucursalLock,
} from "@/src/features/branches/utils/sucursalLock";
import type { Cobro } from "../interfaces/collection.interface";
import { getCxcSelectionBlockReason } from "./cxcCobroEligibility";

/**
 * Motivo por el que una CxC no se puede elegir en el Paso 1 del alta de cobro,
 * o `null`. Primero el del CFDI de su factura (cancelado o en cancelación,
 * EC-928, como hoy); luego la moneda: una CxC sin moneda (`moneda_id: null`,
 * la de una factura de otra empresa) no coincide con ninguna cuenta, y la
 * primera CxC elegida fija la del cobro por ID (nucleo-erp#1549): un cobro no
 * mezcla divisas. Por último la sucursal: la de esa misma primera CxC fija la
 * del cobro, que es de una sola (EC-874, `getSucursalLockReason`).
 */
export const getCobroStepCxcBlockReason = (
  cuenta: CuentaPorCobrar,
  lock: (Pick<CuentaPorCobrar, "moneda_id" | "moneda_codigo"> & ConSucursalId) | null,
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
  return getSucursalLockReason(cuenta, sucursalLockFrom(lock), "cobro");
};

/**
 * Candado de sucursal del selector de CxC al editar un borrador: la sucursal
 * del cobro (`cobro.sucursal`, EC-874). `null` en un borrador sin sucursal (sin
 * líneas al guardarse): no hay candado y el `400` del backend sigue de red.
 */
export const cobroDraftSucursalLock = (
  cobro: Pick<Cobro, "sucursal" | "sucursal_nombre">,
): SucursalLock | null =>
  cobro.sucursal !== null ? { id: cobro.sucursal, nombre: cobro.sucursal_nombre } : null;

/**
 * Motivo por el que una CxC no se puede agregar a un borrador (`CxcSelectorDialog`),
 * o `null`: primero el del CFDI de su factura (EC-928), luego la sucursal del
 * borrador. La moneda ya la acota la consulta (la de la cuenta bancaria).
 */
export const getCobroDraftCxcBlockReason = (
  cuenta: CuentaPorCobrar,
  sucursalLock: SucursalLock | null,
): string | null =>
  getCxcSelectionBlockReason(cuenta) ?? getSucursalLockReason(cuenta, sucursalLock, "cobro");
