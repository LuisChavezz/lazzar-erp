import type { QueryClient } from "@tanstack/react-query";
import {
  createCatalogSelectorHooks,
  WMS_SELECTOR_FRESHNESS,
} from "@/src/hooks/createCatalogSelectorHooks";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import {
  CATALOG_SELECTOR_PAGE_SIZE,
  toCatalogSelectorQuery,
  type CatalogSelectorParams,
} from "@/src/utils/catalogSelectorQuery";
import { getPickingSelector } from "../services/actions";
import type { PackingOnboardingPicking } from "../interfaces/packing-onboarding.interface";

/**
 * Prefijo de las consultas de `wms/pickings/selector/` (surtidos por empacar).
 * Cuelga de `["packing-onboarding"]`: lo que ya invalida ese prefijo (el alta,
 * el traslado, las cancelaciones, la retención del pedido) también relee el
 * selector.
 */
export const PICKING_SELECTOR_KEY = ["packing-onboarding", "pickings-selector"] as const;

export const pickingSelectorQueryKey = (params: CatalogSelectorParams) =>
  [...PICKING_SELECTOR_KEY, toCatalogSelectorQuery(params)] as const;

/** La búsqueda con que abre el Paso 1 (sin texto): la que se relee tras empacar. */
export const DEFAULT_PICKING_SELECTOR_KEY = pickingSelectorQueryKey({
  limit: CATALOG_SELECTOR_PAGE_SIZE,
});

const pickingSelector = createCatalogSelectorHooks<PackingOnboardingPicking, CatalogSelectorParams>({
  queryKey: pickingSelectorQueryKey,
  fetcher: getPickingSelector,
  toastIds: {
    search: "picking-selector-search-refetch-error",
    total: "picking-selector-total-refetch-error",
    byIds: "picking-selector-by-ids-refetch-error",
  },
  searchErrorMessage:
    "No se pudo actualizar la búsqueda de surtidos. Mostrando los resultados anteriores.",
  // Candidatos que cambian con lo que hacen otros usuarios (EC-996).
  freshness: WMS_SELECTOR_FRESHNESS,
});

/**
 * Buscador de surtidos por empacar EN EL SERVIDOR (folio, pedido, cliente,
 * almacén o almacén actual), para `ServerSearchSelectList`.
 */
export const usePickingSearchField = () => pickingSelector.useSearchField();

/**
 * Resuelve por `?ids=` surtidos ya elegidos. Un id que no regresa ya no se puede
 * empacar: el selector no salta las exclusiones con `ids`.
 */
export const usePickingsByIds = (ids: readonly number[]) => pickingSelector.useByIds(ids);

/**
 * El backend rechazó empacar `pickingId` (400 de `picking`): se quita YA de las
 * búsquedas y de la resolución por `ids` en caché, que todavía lo ofrecen, y se
 * marcan para releer la próxima vez que se monten. Así el Paso 1 no vuelve a
 * ofrecerlo aunque la relectura tarde o falle.
 */
export const dropRejectedPicking = (queryClient: QueryClient, pickingId: number) => {
  queryClient.setQueriesData<PaginatedListResponse<PackingOnboardingPicking>>(
    { queryKey: PICKING_SELECTOR_KEY },
    (page) => {
      if (!page || !page.results.some(({ id }) => id === pickingId)) return page;
      return {
        ...page,
        count: Math.max(0, page.count - 1),
        results: page.results.filter(({ id }) => id !== pickingId),
      };
    },
  );
  void queryClient.invalidateQueries({ queryKey: PICKING_SELECTOR_KEY, refetchType: "none" });
};
