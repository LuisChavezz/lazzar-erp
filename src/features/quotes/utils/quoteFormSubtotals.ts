/**
 * Subtotal y descuento EN VIVO de los formularios que capturan partidas
 * (alta y edición de cotización, edición del pedido en Mesa de Control), con la
 * convención del servidor (EC-1084, nucleo-erp#1835): `subtotal` BRUTO (la suma
 * de `cantidad × precio`, sin restar descuentos) y el descuento global se resta
 * antes del IVA. Funciones puras.
 *
 * `baseSubtotal` es `subtotal − descuentoTotal`: sobre él se calcula el IVA y
 * el gran total, con la misma expresión que antes de EC-1085, así que el
 * `gran_total` enviado no cambia para las mismas partidas.
 *
 * El bruto de cada partida sale de `resolveQuoteFormLinePricing`: con precios
 * por talla cargados (edición de cotización, EC-1128) es Σ cantidad × precio de
 * cada talla, el mismo con que `normalizeItem` calcula el `importe`, así que la
 * diferencia con el precio del renglón no aparece como descuento. Sin ellos (el
 * alta, Mesa de Control) es `cantidad × precio`, como siempre.
 */
import { resolveQuoteFormLinePricing, type PricedLine } from "./quoteFormLinePricing";

type SubtotalItem = PricedLine & {
  importe: number | string | null | undefined;
};

export type QuoteFormSubtotals = {
  /** Bruto: Σ `cantidad × precio` (por talla si hay precios cargados). Es el que se envía y se pinta como "Subtotal". */
  subtotal: number;
  /** El descuento global que se envía y se pinta restando. */
  descuentoTotal: number;
  /** `subtotal − descuentoTotal`: la base del IVA (sin los cargos). */
  baseSubtotal: number;
};

const rawAmount = (item: SubtotalItem) => resolveQuoteFormLinePricing(item).amount;

/** Σ del bruto de las partidas. */
const grossSubtotal = (items: readonly SubtotalItem[]) =>
  items.reduce((sum, item) => sum + rawAmount(item), 0);

/** Σ de lo que cada partida descuenta (bruto − `importe`). */
const lineDiscounts = (items: readonly SubtotalItem[]) =>
  items.reduce((sum, item) => sum + (rawAmount(item) - (Number(item.importe) || 0)), 0);

/**
 * Alta de cotización: el descuento global es la suma de los descuentos por
 * partida (hoy siempre 0: el campo no se puede editar). La base es `Σ importe`,
 * la misma suma que antes de EC-1085.
 */
export const computeLineDiscountSubtotals = (items: readonly SubtotalItem[]): QuoteFormSubtotals => ({
  subtotal: grossSubtotal(items),
  descuentoTotal: lineDiscounts(items),
  baseSubtotal: items.reduce((sum, item) => sum + (Number(item.importe) || 0), 0),
});

/**
 * Edición (cotización y pedido en Mesa de Control): el descuento guardado NO se
 * puede reconstruir desde las partidas —se hidratan con descuento 0—, así que se
 * ARRASTRA: `descuento = guardado + descuentos capturados en esta sesión`.
 * Recalcularlo solo desde las partidas lo ponía en 0 al guardar sin tocar nada.
 *
 * `Math.max(0, …)` no es defensa teórica: los descuentos por partida son la
 * resta de un producto contra su propio `toFixed(2)`, así que con descuento 0
 * valen ±1e-16 según los decimales del precio; un residuo NEGATIVO daba
 * `(-1.11e-16).toFixed(2) === "-0.00"` y, con precios de más de dos decimales,
 * un `"-0.01"` real que la siguiente apertura volvía a sumar (un trinquete de un
 * centavo por guardado). El techo (el bruto) evita una base negativa si se
 * borran partidas hasta bajar del descuento.
 */
export const computeCarriedDiscountSubtotals = (
  items: readonly SubtotalItem[],
  storedDescuentoGlobal: number,
): QuoteFormSubtotals => carriedDiscount(items, storedDescuentoGlobal).subtotals;

/** El recorte de `computeCarriedDiscountSubtotals` y el descuento que pedía antes de él. */
const carriedDiscount = (items: readonly SubtotalItem[], storedDescuentoGlobal: number) => {
  const subtotal = grossSubtotal(items);
  const requested = storedDescuentoGlobal + lineDiscounts(items);
  const descuentoTotal = Math.min(Math.max(0, requested), Math.max(0, subtotal));
  return {
    requested,
    subtotals: { subtotal, descuentoTotal, baseSubtotal: subtotal - descuentoTotal },
  };
};

export interface CarriedDiscountAdjustment {
  /** El descuento antes del recorte: el guardado más los capturados en la sesión. */
  from: number;
  /** El que se enviará (`descuentoTotal`). */
  to: number;
}

const toCents = (value: number) => Math.round(value * 100) / 100;

/**
 * ¿El recorte de `computeCarriedDiscountSubtotals` cambia el descuento? Pasa
 * con un `descuento_global` guardado mayor que el bruto (pedidos viejos, o
 * partidas borradas hasta bajar del descuento) o negativo. El servidor
 * (nucleo-erp#1915) acepta el descuento recortado y recalcula el `gran_total`
 * con él, así que el formulario tiene que avisarlo antes de guardar.
 *
 * Se compara a centavos: los residuos de ±1e-16 de los descuentos por partida
 * no cuentan como ajuste. `null` si no hay ajuste.
 */
export const getCarriedDiscountAdjustment = (
  items: readonly SubtotalItem[],
  storedDescuentoGlobal: number,
): CarriedDiscountAdjustment | null => {
  const { requested, subtotals } = carriedDiscount(items, storedDescuentoGlobal);
  const from = toCents(requested);
  const to = toCents(subtotals.descuentoTotal);
  return from === to ? null : { from, to };
};
