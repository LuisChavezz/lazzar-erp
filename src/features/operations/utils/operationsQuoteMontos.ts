import { getSavedMontosError } from "@/src/features/quotes/utils/quoteAmounts";
import type { OperationsQuote } from "../interfaces/operations-quote.interface";

/**
 * Lo que `getSavedMontosError` puede revisar con una FILA del listado de Mesa
 * de Control antes de autorizar (EC-563, CO-03). El listado no trae `anticipo`,
 * `flete` ni `seguros` (solo el detalle): antes del EC-1073 el tipo los
 * declaraba y llegaban `undefined`, que cuenta 0. Aquí se pasan como `null`
 * (también 0), así que el comportamiento es el MISMO: el único error que puede
 * salir es "anticipo mayor al total" con un `gran_total` NEGATIVO. El resto de
 * las reglas las revisa el backend al autorizar y su 400 se muestra tal cual.
 */
export const getListRowMontosError = (row: Pick<OperationsQuote, "gran_total">): string | null =>
  getSavedMontosError({ anticipo: null, flete: null, seguros: null, gran_total: row.gran_total });
