import { normalizeCapturedDecimal } from "./decimal";

/**
 * Moneda local: la única en la que el backend no pide tipo de cambio (lo fija
 * en 1 en cobros y lo ignora en facturas).
 */
export const LOCAL_CURRENCY = "MXN";

/**
 * ¿Esta moneda pide tipo de cambio? Toda moneda distinta de MXN, comparada como
 * el backend (`codigo_iso` en mayúsculas); un código vacío cuenta como "no
 * MXN". `null` = todavía no hay moneda (no elegida o desconocida): no se pide.
 * Fuente única para cobros, emisión de facturas y facturas pendientes de cobro.
 */
export const requiresTipoCambio = (codigoIso: string | null): boolean =>
  codigoIso !== null && codigoIso.trim().toUpperCase() !== LOCAL_CURRENCY;

/**
 * `tipo_cambio` es `DecimalField(max_digits=18, decimal_places=6)` en cobros y
 * en facturas: hasta 12 enteros y 6 decimales. Es el tope por defecto.
 */
const DEFAULT_MAX_INTEGER_DIGITS = 12;

/**
 * `OrdenCompra.tipo_cambio` es `DecimalField(max_digits=12, decimal_places=6)`:
 * hasta 6 enteros y 6 decimales.
 */
export const PURCHASE_ORDER_TIPO_CAMBIO_INTEGER_DIGITS = 6;

/**
 * Error de un tipo de cambio CAPTURADO (MXN por unidad de `moneda`), o `null`
 * si es válido: obligatorio, con hasta 6 decimales y mayor a 0
 * (`min_value=0.000001` en el backend). Compartido por los formularios de
 * cobros, emisión de facturas y órdenes de compra; cada uno decide cuándo lo
 * pide. `maxIntegerDigits` es el tope de enteros de SU columna (12 salvo que
 * se indique otro).
 */
export const getTipoCambioError = (
  captured: string,
  moneda: string,
  { maxIntegerDigits = DEFAULT_MAX_INTEGER_DIGITS }: { maxIntegerDigits?: number } = {},
): string | null => {
  const tipoCambio = normalizeCapturedDecimal(captured);
  if (!tipoCambio) return `Indica el tipo de cambio (MXN por ${moneda})`;
  const pattern = new RegExp(`^\\d{1,${maxIntegerDigits}}(\\.\\d{1,6})?$`);
  if (!pattern.test(tipoCambio) || Number(tipoCambio) <= 0) {
    return maxIntegerDigits === DEFAULT_MAX_INTEGER_DIGITS
      ? "Tipo de cambio inválido: debe ser mayor a 0, con hasta 6 decimales"
      : `Tipo de cambio inválido: debe ser mayor a 0, con hasta ${maxIntegerDigits} enteros y 6 decimales`;
  }
  return null;
};
