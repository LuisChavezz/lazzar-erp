import { LOCAL_CURRENCY } from "@/src/utils/tipoCambio";
import type { Currency } from "../interfaces/currency.interface";

/** Moneda del catálogo con esa PK; `null` si el catálogo no ha cargado o no la trae. */
export const findCurrency = (
  currencies: Currency[] | null | undefined,
  id: number | null | undefined
): Currency | null => currencies?.find((item) => item.id === id) ?? null;

/** Etiqueta de una moneda: "MXN - Peso mexicano". */
export const getCurrencyLabel = (currency: Pick<Currency, "codigo_iso" | "nombre">): string =>
  `${currency.codigo_iso} - ${currency.nombre}`;

/**
 * Moneda que un formulario NUEVO preselecciona (EC-1069): MXN, identificada por
 * su `codigo_iso` en el catálogo (nunca por un id fijo). `codigo_iso` no es
 * único (puede haber una global y una de la empresa con el mismo código), así
 * que solo se elige si hay EXACTAMENTE una MXN activa; con varias no hay forma
 * de saber cuál es "la" moneda local y no se preselecciona nada. Las monedas
 * sin `activo` (catálogos que ya solo traen activas) cuentan como activas.
 */
export const findLocalCurrencyId = (
  currencies: readonly { id: number; codigo_iso: string; activo?: boolean }[] | null | undefined,
): number | null => {
  const locales = (currencies ?? []).filter(
    (item) =>
      item.activo !== false && item.codigo_iso.trim().toUpperCase() === LOCAL_CURRENCY,
  );
  return locales.length === 1 ? locales[0].id : null;
};
