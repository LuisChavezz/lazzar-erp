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
 *   cuesta ese precio.
 * - Si el precio del renglón cambió, todas las tallas cuestan el del renglón.
 *   Si vuelve al cargado, los precios cargados regresan.
 * - Las tallas nuevas y las cargadas sin precio cuestan lo del renglón.
 *
 * La edición envía SIEMPRE ese precio efectivo como `tallas[].precio_unitario`
 * (nunca `null`, que es 400, y nunca omitido): sin él, el servidor deduce el
 * precio por su llave (producto, color, precio guardado del renglón, talla) y
 * puede guardar otro distinto del que se ve — una talla quitada y vuelta a
 * agregar recupera su precio viejo, y dos partidas del mismo producto y color
 * pueden tomar el de la otra.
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
   * `tallas[].precio_unitario` de cada talla, en el orden de `tallas`: su
   * precio efectivo con 2 decimales. Siempre definido, nunca `null`.
   */
  sizePricesToSend: string[];
  /** Importe bruto de la partida (antes del descuento por partida). */
  amount: number;
  /** Precio menor y mayor de las tallas (sin tallas, el del renglón). */
  range: QuoteLinePriceRange;
  /** Las tallas tienen precios efectivos distintos. */
  hasMixedPrices: boolean;
  /**
   * Alguna talla cuesta distinto del precio del renglón (rango o un precio
   * común que no es el del renglón, p. ej. renglón 10.00 y todas a 12.00): el
   * precio del renglón solo no explica el importe.
   */
  sizePricesDifferFromLine: boolean;
};

const isPrice = (value: number | null | undefined): value is number =>
  typeof value === "number" && Number.isFinite(value);

/** Centavos del precio efectivo de una talla: el suyo o, si es nulo, el del renglón. */
const sizePriceCents = (sizePrice: number | null, rowPrice: number): number =>
  toCents(sizePrice ?? rowPrice);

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
      (sizePriceCents(size.precio_unitario, rowPrice) / 100).toFixed(2),
    ),
    amount: applies
      ? getQuoteLineAmount(source)
      : (Number(line.cantidad) || 0) * (Number(line.precio) || 0),
    range,
    hasMixedPrices: range.min !== range.max,
    sizePricesDifferFromLine:
      toCents(range.min) !== toCents(rowPrice) || toCents(range.max) !== toCents(rowPrice),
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

type PayloadSize = { tallaId: number; cantidad: Amount; loadedPrice?: number | null };

/**
 * Tallas del payload de la EDICIÓN: `talla`, `cantidad`, el precio EFECTIVO de
 * cada una como `precio_unitario` (siempre, nunca `null`: omitirlo dejaría que
 * el servidor lo dedujera por su llave y guardara otro) y la configuración
 * común de la partida. El precio se resuelve sobre el MISMO arreglo que se
 * recorre, así que va alineado con `tallas` aunque llegue reordenado o filtrado.
 */
export const buildEditSizesPayload = <Config extends object>(
  line: PricedLine & { tallas?: readonly PayloadSize[] | null },
  config: Config,
): ({ talla: number; cantidad: number; precio_unitario: string } & Config)[] => {
  const tallas: readonly PayloadSize[] = line.tallas ?? [];
  const { sizePricesToSend } = resolveQuoteFormLinePricing({ ...line, tallas });
  return tallas.map((size, index) => ({
    talla: size.tallaId,
    cantidad: Math.max(0, Number(size.cantidad) || 0),
    precio_unitario:
      sizePricesToSend[index] ?? (toCents(Number(line.precio) || 0) / 100).toFixed(2),
    ...config,
  }));
};
