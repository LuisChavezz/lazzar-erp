import type { SerieFolio } from "../interfaces/serie-folio.interface";

/** Lo que se lee cuando la serie no tiene folio final. */
export const NO_FOLIO_LIMIT_LABEL = "Sin límite";

/** Valor de un campo de folio: vacío es "sin valor" (`null`), distinto de un 0 escrito. */
export const parseFolioInput = (raw: string): number | null => (raw === "" ? null : Number(raw));

/**
 * Regla cruzada de folios como función pura: la usan el `refine` del schema y
 * `useSerieFolioForm`, que la reevalúa en el blur de `folio_final` y al cambiar
 * `folio_inicial`. Mismo arreglo que `isHoraRangeValid` en turnos.
 *
 * Sin folio final no hay límite que comparar. El inicial es el que aplicaría el
 * backend (`get_siguiente_folio`): vacío o 0 empieza en 1.
 */
export const isFolioRangeValid = (folioInicial: number | null, folioFinal: number | null) =>
  folioFinal === null || folioFinal >= (folioInicial || 1);

/** Texto de la columna "Rango". Sin folio inicial la serie empieza en 1. */
export const formatFolioRange = ({
  folio_inicial,
  folio_final,
}: Pick<SerieFolio, "folio_inicial" | "folio_final">): string =>
  `${folio_inicial ?? 1} - ${folio_final ?? NO_FOLIO_LIMIT_LABEL}`;
