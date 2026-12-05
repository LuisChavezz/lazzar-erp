import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import { CATALOG_SELECTOR_MAX_IDS } from "@/src/utils/catalogSelectorQuery";

/**
 * TODAS las filas de un `selector/` con el contrato de EC-886, pidiendo páginas
 * llenas (`limit` = tope del backend, 500) con `offset` hasta cubrir `count`.
 * Para pantallas que necesitan el conjunto completo (el pase de lista), no una
 * página de búsqueda.
 *
 * Se detiene cuando ya juntó `count` filas, cuando una página llega vacía o
 * cuando el backend dice que no hay siguiente (`next: null`): una página vacía
 * con `count` mayor (filas borradas entre dos páginas) no cicla para siempre.
 * Devuelve el `count` de la ÚLTIMA página, el más reciente.
 */
export const fetchAllSelectorPages = async <TItem, TParams extends { limit?: number; offset?: number }>(
  fetchPage: (params: TParams) => Promise<PaginatedListResponse<TItem>>,
  params: Omit<TParams, "limit" | "offset">,
  pageSize: number = CATALOG_SELECTOR_MAX_IDS,
): Promise<{ results: TItem[]; count: number }> => {
  const results: TItem[] = [];
  let count = 0;
  for (let offset = 0; ; offset += pageSize) {
    const page = await fetchPage({ ...params, limit: pageSize, offset } as TParams);
    results.push(...page.results);
    count = page.count;
    if (page.results.length === 0 || page.next === null || results.length >= page.count) {
      return { results, count };
    }
  }
};

/** Cuántas filas cargó una página de selector frente a cuántas hay (`count`). */
export interface SelectorOverflow {
  loaded: number;
  total: number;
}

/**
 * ¿La página cargada se quedó corta? Un `<select>` precargado con UNA página
 * (500 como máximo) no debe recortar en silencio: con `count` mayor que lo
 * cargado devuelve ambos números para avisarlo; si cabe todo (o la página no
 * ha llegado), `null`.
 */
export const getSelectorOverflow = (
  page: Pick<PaginatedListResponse<unknown>, "count" | "results"> | undefined,
): SelectorOverflow | null =>
  page && page.count > page.results.length
    ? { loaded: page.results.length, total: page.count }
    : null;
