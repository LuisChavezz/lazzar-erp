/**
 * Precios por talla de una partida del FORMULARIO de cotización (EC-1128).
 * Funciones puras.
 *
 * El formulario no captura precios por talla: la edición DEVUELVE los que
 * cargó. Cada talla trae el precio con que se cargó (`loadedPrice`, puede ser
 * `null`) y la partida, el precio del renglón con que se cargó
 * (`loadedLinePrice`). Regla, la misma que aplica el servidor al guardar
 * (nucleo-erp#1910):
 *
 * - Mientras el precio del renglón sea el cargado, una talla con precio cargado
 *   cuesta ese precio y se envía como `tallas[].precio_unitario`.
 * - Si el precio del renglón cambió, todas las tallas cuestan el del renglón y
 *   ninguna lo envía. Si vuelve al cargado, los precios cargados regresan.
 * - Las tallas nuevas y las cargadas sin precio cuestan lo del renglón y no lo
 *   envían. Nunca se envía `null` (el backend responde 400).
 *
 * El importe con precios cargados se calcula en centavos con la regla del
 * servidor (`getQuoteLineAmount`). Una partida SIN precios cargados (el alta,
 * Mesa de Control, una partida nueva o con el precio cambiado) conserva la
 * expresión de siempre, `cantidad × precio`, para que sus importes no cambien
 * ni en un residuo de punto flotante.
 */
import {
  getQuoteLineAmount,
  getQuoteLinePriceRange,
  getQuoteSizePrice,
  toCents,
  type QuoteLinePriceRange,
} from "./quoteServerTotals";

type Amount = number | string | null | undefined;

type PricedSize = {
  cantidad: Amount;
  loadedPrice?: number | null;
};

/** Lo que el cálculo lee de una partida; `QuoteItem` lo cumple. */
export type PricedLine = {
  cantidad: Amount;
  precio: Amount;
  loadedLinePrice?: number | null;
  tallas?: readonly PricedSize[] | null;
};

export type QuoteFormLinePricing = {
  /** Los precios cargados aplican: el renglón conserva su precio cargado y alguna talla trae uno. */
  appliesLoadedPrices: boolean;
  /** Precio efectivo de cada talla, en el orden de `tallas`. */
  sizePrices: number[];
  /**
   * `tallas[].precio_unitario` de cada talla, en el orden de `tallas`:
   * `undefined` cuando la clave se OMITE. Nunca `null`.
   */
  sizePricesToSend: (string | undefined)[];
  /** Importe bruto de la partida (antes del descuento por partida). */
  amount: number;
  /** Precio menor y mayor de las tallas (sin tallas, el del renglón). */
  range: QuoteLinePriceRange;
  /** Las tallas tienen precios efectivos distintos. */
  hasMixedPrices: boolean;
};

const isPrice = (value: number | null | undefined): value is number =>
  typeof value === "number" && Number.isFinite(value);

/**
 * Los precios cargados aplican: hay precio de renglón cargado, el actual es
 * el mismo (comparado en centavos, no como texto) y alguna talla trae precio.
 */
export const appliesLoadedSizePrices = (line: PricedLine): boolean =>
  isPrice(line.loadedLinePrice) &&
  toCents(line.precio) === toCents(line.loadedLinePrice) &&
  (line.tallas ?? []).some((size) => isPrice(size.loadedPrice));

/** Precio efectivo, importe, rango y lo que se envía por talla de una partida. */
export const resolveQuoteFormLinePricing = (line: PricedLine): QuoteFormLinePricing => {
  const applies = appliesLoadedSizePrices(line);
  const rowPrice = isPrice(Number(line.precio)) ? Number(line.precio) : 0;
  // La partida con la forma de la API: `precio_unitario` de la talla es el
  // cargado si aplica y `null` (= el del renglón) si no.
  const source = {
    precio_unitario: rowPrice,
    tallas: (line.tallas ?? []).map((size) => ({
      cantidad: Number(size.cantidad) || 0,
      precio_unitario: applies && isPrice(size.loadedPrice) ? size.loadedPrice : null,
    })),
  };
  const range = getQuoteLinePriceRange(source);
  return {
    appliesLoadedPrices: applies,
    sizePrices: source.tallas.map((size) => getQuoteSizePrice(size, rowPrice)),
    sizePricesToSend: source.tallas.map((size) =>
      size.precio_unitario === null ? undefined : (toCents(size.precio_unitario) / 100).toFixed(2),
    ),
    amount: applies
      ? getQuoteLineAmount(source)
      : (Number(line.cantidad) || 0) * (Number(line.precio) || 0),
    range,
    hasMixedPrices: range.min !== range.max,
  };
};

type IdentityLine = PricedLine & {
  productoId?: number | null;
  colorId?: number | null;
  producto_nombre_externo?: string | null;
};

/**
 * La partida dejó de ser la misma prenda: cambió el producto, el color o el
 * nombre de la muestra. Los precios cargados son de la anterior.
 */
export const hasLineIdentityChanged = (previous: IdentityLine, next: IdentityLine): boolean =>
  (previous.productoId ?? null) !== (next.productoId ?? null) ||
  (previous.colorId ?? null) !== (next.colorId ?? null) ||
  (previous.producto_nombre_externo ?? null) !== (next.producto_nombre_externo ?? null);

/** La partida sin precios cargados: cuesta lo del renglón en todas sus tallas. */
export const withoutLoadedSizePrices = <T extends PricedLine>(line: T): T => {
  if (line.loadedLinePrice == null && !(line.tallas ?? []).some((size) => size.loadedPrice != null)) {
    return line;
  }
  return {
    ...line,
    loadedLinePrice: undefined,
    ...(line.tallas && {
      tallas: line.tallas.map((size) => ({ ...size, loadedPrice: undefined })),
    }),
  };
};

/**
 * La partida que se guarda al reemplazar `previous` por `next`: si cambió la
 * prenda, sin precios cargados.
 */
export const keepLoadedSizePricesForSameLine = <T extends IdentityLine>(previous: T | undefined, next: T): T =>
  previous && hasLineIdentityChanged(previous, next) ? withoutLoadedSizePrices(next) : next;
