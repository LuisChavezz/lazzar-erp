import type { ReceiptOnboardingSerieFolio } from "../interfaces/receipt-onboarding.interface";

/** Series de folio de recepción que el backend reconoce (`_serie_folio_recepcion`). */
export const RECEIPT_SERIE_CODES = ["RC", "RT", "RZ"] as const;
export type ReceiptSerieCodigo = (typeof RECEIPT_SERIE_CODES)[number];

/**
 * Series que el formulario ofrece, en este orden (EC-1124): RT o RZ, siempre
 * elegida por el usuario. RC ya no se ofrece aunque la sucursal la tenga; el
 * backend la sigue usando por omisión cuando no llega `serie_codigo`
 * (nucleo-erp#1911), así que el formulario siempre la manda.
 */
export const RECEIPT_OFFERED_SERIE_CODES = ["RT", "RZ"] as const satisfies readonly ReceiptSerieCodigo[];

const isReceiptSerieCodigo = (value: string): value is ReceiptSerieCodigo =>
  (RECEIPT_SERIE_CODES as readonly string[]).includes(value);

/**
 * El `serie_codigo` que el POST de la recepción espera para una serie del
 * onboarding (`catalogos.series_recepcion`). El backend acepta dos formas de
 * configurarla (`compras/api/views.py`, `_serie_folio_recepcion`): tipo
 * `RECEPCION` con serie RC/RT/RZ, o el tipo de documento mismo RC/RT/RZ. En la
 * primera el código es la serie; en la segunda, el tipo. `null` si no es
 * ninguna de las tres.
 */
export const receiptSerieCodigo = (serie: ReceiptOnboardingSerieFolio): ReceiptSerieCodigo | null => {
  const tipo = serie.tipo_documento.trim().toUpperCase();
  const codigo = tipo === "RECEPCION" ? serie.serie.trim().toUpperCase() : tipo;
  return isReceiptSerieCodigo(codigo) ? codigo : null;
};

/**
 * Series que se ofrecen para recibir en la sucursal de la orden (EC-922,
 * EC-1124): las RT y RZ activas de esa sucursal, sin repetir, en ese orden. El
 * onboarding trae solo series activas, de toda la empresa y sin tope (#1291);
 * la recepción se folia con la serie de la sucursal de la OC, la OP o la SM
 * (`candidateSucursalId`). Sin sucursal no hay ninguna. No se preselecciona
 * ninguna: la elige el usuario.
 */
export const receiptSeriesOfrecidas = (
  series: readonly ReceiptOnboardingSerieFolio[],
  sucursalId: number | null,
): ReceiptSerieCodigo[] => {
  if (sucursalId === null) return [];
  const codigos = new Set(
    series
      .filter((s) => s.sucursal_id === sucursalId)
      .map(receiptSerieCodigo)
      .filter((c): c is ReceiptSerieCodigo => c !== null),
  );
  return RECEIPT_OFFERED_SERIE_CODES.filter((c) => codigos.has(c));
};
