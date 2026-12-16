/**
 * Importes de una cotización GUARDADA tal como los calcula el servidor
 * (nucleo-erp#1835, EC-1084), para los documentos que ve el cliente (PDF y
 * correo) y el detalle de solo lectura (EC-1085). Funciones puras.
 *
 * Regla del servidor:
 * - `subtotal_talla = cantidad × (precio de la talla o, si es nulo, del renglón)`
 * - `subtotal_linea = Σ subtotal_talla`; `subtotal = Σ subtotal_linea` (bruto)
 * - `gran_total = (subtotal − descuento_global + servicios extra + flete +
 *   seguros + otros cargos) × (1 + iva/100)`; `importe_sin_iva` es esa base e
 *   `importe_iva` el IVA.
 *
 * Aquí no se recalcula nada de eso: se leen los montos guardados. La única
 * excepción es el importe de un renglón viejo que trae `subtotal_linea` en 0
 * (ver `getQuoteLineAmount`).
 */

/** Centavos de un monto de la API (string o número); lo que no es número cuenta 0. */
export const toCents = (value: string | number | null | undefined): number => {
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.round(amount * 100) : 0;
};

type QuoteLineSource = {
  precio_unitario?: string | number | null;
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

/**
 * Precio efectivo de una talla: el suyo o, si es nulo, el del renglón (la regla
 * del servidor para `subtotal_talla`), en la moneda de la cotización.
 */
export const getQuoteSizePrice = (
  talla: QuoteLineSource["tallas"][number],
  rowPrice: string | number | null | undefined,
): number => sizePriceCents(talla, toCents(rowPrice)) / 100;

/**
 * Importe de una talla: `subtotal_talla` guardado; si viene en 0 (cotización
 * vieja), `cantidad × getQuoteSizePrice`, igual que `getQuoteLineAmount`.
 */
export const getQuoteSizeAmount = (
  talla: QuoteLineSource["tallas"][number],
  rowPrice: string | number | null | undefined,
): number => {
  const stored = toCents(talla.subtotal_talla);
  if (stored !== 0) return stored / 100;
  return (sizePriceCents(talla, toCents(rowPrice)) * (Number(talla.cantidad) || 0)) / 100;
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

/** Texto de un rango de precios: "menor – mayor", con el formateador de la vista. */
export const formatQuotePriceRange = (
  { min, max }: QuoteLinePriceRange,
  formatMoney: (amount: number) => string,
): string => `${formatMoney(min)} – ${formatMoney(max)}`;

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
  const range = getQuoteLinePriceRange(detail);
  const { min, max } = range;
  if (min !== max) return formatQuotePriceRange(range, formatMoney);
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
  | "ieps"
  | "otros_cargos"
  | "importe_sin_iva"
  | "importe_iva"
  | "gran_total";

export type QuoteTotalsRow = {
  key: QuoteTotalsRowKey;
  label: string;
  /** Monto tal como llega (o la suma de los servicios); `undefined` si falta. */
  amount: string | number | undefined;
  /**
   * Se resta (el descuento): un monto positivo se pinta con "-" y uno negativo
   * (un descuento heredado de antes de EC-1084) con "+", porque suma.
   */
  negative?: boolean;
};

type QuoteTotalsSource = {
  subtotal?: string;
  descuento_global?: string;
  flete?: string;
  seguros?: string;
  ieps?: string;
  envio?: string;
  programa_bordados?: string;
  bordado_pantalones_extras?: string;
  serigrafia?: string;
  reflejante?: string;
  iva?: number | string;
  importe_sin_iva?: number;
  importe_iva?: string;
  gran_total?: string;
  servicios_extras?: readonly { monto?: string | number | null; cantidad: number | string }[];
};

/**
 * Cargos de cabecera que el servidor suma a la base del IVA junto con `flete`,
 * `seguros` y los servicios extra: `OTROS_CARGOS` de nucleo-erp (#1838, antes
 * `CARGOS_SIN_REGLA`), que ya no conservan el `gran_total` del cliente.
 *
 * `ieps` también es de `OTROS_CARGOS` y está en `importe_sin_iva`, pero no va
 * aquí: es un impuesto y se pinta en su propio renglón "IEPS", no mezclado con
 * los cargos de servicio.
 */
const OTROS_CARGOS_KEYS = [
  "envio",
  "programa_bordados",
  "bordado_pantalones_extras",
  "serigrafia",
  "reflejante",
] as const;

/**
 * Renglones del bloque de totales, en el orden en que el servidor los suma:
 * subtotal bruto, −descuento global (si no es 0), servicios extra, flete,
 * seguros y otros cargos (cada uno solo si es mayor a 0), base antes de IVA
 * (`importe_sin_iva`), IVA (`importe_iva`, con la tasa en la etiqueta) y total
 * (`gran_total`). Todos son los montos guardados; el anticipo no es parte de la
 * cuenta y cada vista lo pinta aparte.
 */
export const buildQuoteTotalsRows = (quote: QuoteTotalsSource): QuoteTotalsRow[] => {
  const extraServices = getQuoteExtraServicesTotal(quote.servicios_extras);
  const otherCharges = OTROS_CARGOS_KEYS.reduce((sum, key) => sum + toCents(quote[key]), 0) / 100;
  const ivaRate = quote.iva === undefined || quote.iva === null || quote.iva === "" ? null : Number(quote.iva);
  const rows: (QuoteTotalsRow | false)[] = [
    { key: "subtotal", label: "Subtotal", amount: quote.subtotal },
    toCents(quote.descuento_global) !== 0 && {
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
    toCents(quote.ieps) !== 0 && { key: "ieps", label: "IEPS", amount: quote.ieps },
    toCents(otherCharges) !== 0 && { key: "otros_cargos", label: "Otros cargos", amount: otherCharges },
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

/**
 * Texto de un renglón de totales con el formateador de la vista. Un renglón que
 * se resta sale "-MXN 100.00"; si su monto es negativo, suma: "+MXN 10.00".
 */
export const formatQuoteTotalsRow = (
  row: QuoteTotalsRow,
  formatMoney: (amount: string | number | null | undefined) => string,
): string => {
  if (!row.negative) return formatMoney(row.amount);
  const amount = Number(row.amount);
  if (row.amount === undefined || row.amount === "" || !Number.isFinite(amount)) return formatMoney(row.amount);
  return amount < 0 ? `+${formatMoney(-amount)}` : `-${formatMoney(row.amount)}`;
};
