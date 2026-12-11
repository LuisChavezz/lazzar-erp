import { formatMoneyValueOrDash } from "@/src/utils/formatCurrency";
import type { SupplierReturn, SupplierReturnLine } from "../interfaces/supplier-return.interface";

/** Moneda de los importes: el backend valúa la devolución en pesos (`_costo_oc`). */
export const SUPPLIER_RETURN_MONEDA = "MXN";

/**
 * Regla de importes de una devolución a proveedor (EC-1087): se muestran solo
 * si el usuario los puede ver (`canSeeAmounts`, regla de compras) Y la
 * respuesta trae la llave. Hoy el backend los manda a todos; cuando los quite
 * por rol, la pantalla sigue igual: sin llave no hay "$0.00", hay "—" o nada.
 */
const hasAmount = (value: string | null | undefined): value is string =>
  typeof value === "string" && value.trim() !== "";

/** Texto de un importe en una celda: el importe o "—". */
export const supplierReturnAmountText = (
  canSeeAmounts: boolean,
  value: string | null | undefined,
  overrides?: Parameters<typeof formatMoneyValueOrDash>[2],
): string =>
  canSeeAmounts && hasAmount(value) ? formatMoneyValueOrDash(value, SUPPLIER_RETURN_MONEDA, overrides) : "—";

/** ¿Se muestra el bloque del total? */
export const showsSupplierReturnTotal = (
  canSeeAmounts: boolean,
  supplierReturn: Pick<SupplierReturn, "total">,
): boolean => canSeeAmounts && hasAmount(supplierReturn.total);

/** ¿Algún renglón trae el costo unitario o el importe que se puede mostrar? */
export const showsSupplierReturnLineAmounts = (
  canSeeAmounts: boolean,
  lines: readonly Pick<SupplierReturnLine, "costo_unitario" | "importe">[],
): boolean => canSeeAmounts && lines.some((line) => hasAmount(line.costo_unitario) || hasAmount(line.importe));
