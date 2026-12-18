import { formatAmountNoCurrency, formatMoneyValueOrDash } from "@/src/utils/formatCurrency";

/**
 * Importe de un pedido en listados y exportaciones (`subtotal`, `gran_total` de
 * `PedidoListItem`): número con 2 decimales SIN símbolo, y "—" si el backend no
 * lo manda (filtro contable). Sin símbolo: un "$" afirmaría pesos en un pedido
 * en otra moneda. Para pintar el código de la fila,
 * `formatOrderAmountWithCurrencyOrDash`.
 */
export const formatOrderAmountOrDash = (value: string | number | null | undefined): string =>
  formatAmountNoCurrency(value);

/**
 * Importe de un pedido con el CÓDIGO de su moneda ("MXN 878.00"), como las
 * cotizaciones de Mesa de Control (EC-1145). Sin código va sin símbolo, y sin
 * importe, "—".
 */
export const formatOrderAmountWithCurrencyOrDash = (
  value: string | number | null | undefined,
  monedaCodigo: string | null | undefined,
): string =>
  formatMoneyValueOrDash(value, monedaCodigo?.trim() || null, { currencyDisplay: "code" });
