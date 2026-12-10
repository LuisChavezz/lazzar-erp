/**
 * Importes de una cotización GUARDADA tal como los calcula el servidor
 * (nucleo-erp#1835, EC-1084), para los documentos que ve el cliente (PDF y
 * correo) y el detalle de solo lectura (EC-1085). Funciones puras.
 *
 * Regla del servidor:
 * - `subtotal_talla = cantidad × (precio de la talla o, si es nulo, del renglón)`
 * - `subtotal_linea = Σ subtotal_talla`; `subtotal = Σ subtotal_linea` (bruto)
 * - `gran_total = (subtotal − descuento_global + servicios extra + flete +
 *   seguros) × (1 + iva/100)`; `importe_sin_iva` es esa base e `importe_iva`
 *   el IVA.
 *
 * Aquí no se recalcula nada de eso: se leen los montos guardados. La única
 * excepción es el importe de un renglón viejo que trae `subtotal_linea` en 0
 * (ver `getQuoteLineAmount`).
 */

/** Centavos de un monto de la API (string o número); lo que no es número cuenta 0. */
const toCents = (value: string | number | null | undefined): number => {
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.round(amount * 100) : 0;
};

type QuoteLineSource = {
  precio_unitario: string | number | null;
  subtotal_linea?: string | number | null;
  tallas: {
    cantidad: number | string;
    precio_unitario?: string | number | null;
    subtotal_talla?: string | number | null;
  }[];
};

/**
 * Importe de un renglón guardado, en la moneda de la cotización.
 *
 * Lee `subtotal_linea`; si viene en 0, `Σ subtotal_talla`; si también, lo
 * calcula con la misma regla del servidor (`cantidad × (precio de la talla ??
 * precio del renglón)`). Las cotizaciones guardadas antes de que el servidor
 * llenara esas columnas (#1121) las traen en 0 aunque el renglón tenga precio:
 * un 0 que los respaldos contradicen no es un importe real. Si los tres dan 0,
 * el renglón vale 0.
 */
export const getQuoteLineAmount = (detail: QuoteLineSource): number => {
  const stored = toCents(detail.subtotal_linea);
  if (stored !== 0) return stored / 100;

  const bySizes = detail.tallas.reduce((sum, talla) => sum + toCents(talla.subtotal_talla), 0);
  if (bySizes !== 0) return bySizes / 100;

  const rowPrice = toCents(detail.precio_unitario);
  const computed = detail.tallas.reduce((sum, talla) => {
    const sizePrice = talla.precio_unitario;
    const price =
      sizePrice === null || sizePrice === undefined || sizePrice === "" ? rowPrice : toCents(sizePrice);
    return sum + price * (Number(talla.cantidad) || 0);
  }, 0);
  return computed / 100;
};

/** Precio efectivo de una talla, en centavos: el suyo o, si es nulo, el del renglón (como el servidor). */
const sizePriceCents = (
  talla: QuoteLineSource["tallas"][number],
  rowPriceCents: number,
): number => {
  const sizePrice = talla.precio_unitario;
  return sizePrice === null || sizePrice === undefined || sizePrice === ""
    ? rowPriceCents
    : toCents(sizePrice);
};

export type QuoteLinePriceRange = { min: number; max: number };

/**
 * Precio menor y mayor de las tallas de un renglón (precio de la talla o, si es
 * nulo, el del renglón), en la moneda de la cotización. Sin tallas, el del
 * renglón. Una cotización de recompra puede traer precios distintos por talla.
 */
export const getQuoteLinePriceRange = (detail: QuoteLineSource): QuoteLinePriceRange => {
  const rowPriceCents = toCents(detail.precio_unitario);
  const prices = detail.tallas.map((talla) => sizePriceCents(talla, rowPriceCents));
  if (prices.length === 0) return { min: rowPriceCents / 100, max: rowPriceCents / 100 };
  return { min: Math.min(...prices) / 100, max: Math.max(...prices) / 100 };
};

/**
 * Texto de la celda "Precio u." del PDF y del correo. Si todas las tallas
 * comparten precio, ese precio (el del renglón tal como llega, si es el mismo);
 * si no, el rango "menor – mayor": el precio del renglón solo no explicaría el
 * importe, que sale de los precios por talla (`getQuoteLineAmount`).
 */
export const formatQuoteLinePrice = (
  detail: QuoteLineSource,
  formatMoney: (amount: string | number | null | undefined) => string,
): string => {
  const { min, max } = getQuoteLinePriceRange(detail);
  if (min !== max) return `${formatMoney(min)} – ${formatMoney(max)}`;
  return toCents(detail.precio_unitario) === Math.round(min * 100)
    ? formatMoney(detail.precio_unitario)
    : formatMoney(min);
};

/** Total de los servicios extra (`Σ monto × cantidad`), en la moneda de la cotización. */
export const getQuoteExtraServicesTotal = (
  servicios: readonly { monto?: string | number | null; cantidad: number | string }[] | undefined,
): number =>
  (servicios ?? []).reduce(
    (sum, servicio) => sum + toCents(servicio.monto) * (Number(servicio.cantidad) || 0),
    0,
  ) / 100;

export type QuoteTotalsRowKey =
  | "subtotal"
  | "descuento_global"
  | "servicios_extras"
  | "flete"
  | "seguros"
  | "importe_sin_iva"
  | "importe_iva"
  | "gran_total";

export type QuoteTotalsRow = {
  key: QuoteTotalsRowKey;
  label: string;
  /** Monto tal como llega (o la suma de los servicios); `undefined` si falta. */
  amount: string | number | undefined;
  /** Se resta (el descuento): se pinta con signo menos. */
  negative?: boolean;
};

type QuoteTotalsSource = {
  subtotal?: string;
  descuento_global?: string;
  flete?: string;
  seguros?: string;
  iva?: number | string;
  importe_sin_iva?: number;
  importe_iva?: string;
  gran_total?: string;
  servicios_extras?: readonly { monto?: string | number | null; cantidad: number | string }[];
};

/**
 * Renglones del bloque de totales, en el orden en que el servidor los suma:
 * subtotal bruto, −descuento global, servicios extra, flete y seguros (cada uno
 * solo si es mayor a 0), base antes de IVA (`importe_sin_iva`), IVA
 * (`importe_iva`, con la tasa en la etiqueta) y total (`gran_total`). Todos son
 * los montos guardados; el anticipo no es parte de la cuenta y cada vista lo
 * pinta aparte.
 */
export const buildQuoteTotalsRows = (quote: QuoteTotalsSource): QuoteTotalsRow[] => {
  const extraServices = getQuoteExtraServicesTotal(quote.servicios_extras);
  const ivaRate = quote.iva === undefined || quote.iva === null || quote.iva === "" ? null : Number(quote.iva);
  const rows: (QuoteTotalsRow | false)[] = [
    { key: "subtotal", label: "Subtotal", amount: quote.subtotal },
    toCents(quote.descuento_global) > 0 && {
      key: "descuento_global",
      label: "Descuento global",
      amount: quote.descuento_global,
      negative: true,
    },
    toCents(extraServices) > 0 && {
      key: "servicios_extras",
      label: "Servicios extra",
      amount: extraServices,
    },
    toCents(quote.flete) > 0 && { key: "flete", label: "Flete", amount: quote.flete },
    toCents(quote.seguros) > 0 && { key: "seguros", label: "Seguros", amount: quote.seguros },
    { key: "importe_sin_iva", label: "Importe sin IVA", amount: quote.importe_sin_iva },
    {
      key: "importe_iva",
      label: ivaRate !== null && Number.isFinite(ivaRate) ? `IVA (${ivaRate}%)` : "IVA",
      amount: quote.importe_iva,
    },
    { key: "gran_total", label: "Total", amount: quote.gran_total },
  ];
  return rows.filter((row): row is QuoteTotalsRow => row !== false);
};

/** Texto de un renglón de totales con el formateador de la vista ("-$100.00" si se resta). */
export const formatQuoteTotalsRow = (
  row: QuoteTotalsRow,
  formatMoney: (amount: string | number | null | undefined) => string,
): string => {
  const text = formatMoney(row.amount);
  return row.negative && text !== "-" ? `-${text}` : text;
};
