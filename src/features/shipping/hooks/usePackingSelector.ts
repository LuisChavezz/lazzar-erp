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
import { getPackingSelector } from "../services/actions";
import type { ShipmentOnboardingPacking } from "../interfaces/shipping-onboarding.interface";

/**
 * Prefijo de las consultas de `wms/packings/selector/` (embarques por
 * despachar). Cuelga de `["shipping-onboarding"]`: lo que ya invalida ese
 * prefijo (el alta de packing y de despacho, las cancelaciones, la retención
 * del pedido) también relee el selector.
 */
export const PACKING_SELECTOR_KEY = ["shipping-onboarding", "packings-selector"] as const;

export const packingSelectorQueryKey = (params: CatalogSelectorParams) =>
  [...PACKING_SELECTOR_KEY, toCatalogSelectorQuery(params)] as const;

/** La búsqueda con que abre "Nuevo envío" (sin texto): la que se relee tras enviar. */
export const DEFAULT_PACKING_SELECTOR_KEY = packingSelectorQueryKey({
  limit: CATALOG_SELECTOR_PAGE_SIZE,
});

const packingSelector = createCatalogSelectorHooks<ShipmentOnboardingPacking, CatalogSelectorParams>({
  queryKey: packingSelectorQueryKey,
  fetcher: getPackingSelector,
  toastIds: {
    search: "packing-selector-search-refetch-error",
    total: "packing-selector-total-refetch-error",
    byIds: "packing-selector-by-ids-refetch-error",
  },
  searchErrorMessage:
    "No se pudo actualizar la búsqueda de embarques. Mostrando los resultados anteriores.",
  // Candidatos que cambian con lo que hacen otros usuarios (EC-996).
  freshness: WMS_SELECTOR_FRESHNESS,
});

/**
 * Buscador de embarques por despachar EN EL SERVIDOR (folio, pedido, cliente,
 * almacén o folio del surtido), para `ServerSearchSelectList`.
 */
export const usePackingSearchField = (options: { enabled?: boolean } = {}) =>
  packingSelector.useSearchField({}, options);

/**
 * El backend rechazó despachar `packingId` (400 de `packing`): se quita YA de
 * las búsquedas en caché, que todavía lo ofrecen, y se marcan para releer la
 * próxima vez que se monten. Mismo patrón que `dropRejectedPicking` (packing).
 */
export const dropRejectedPacking = (queryClient: QueryClient, packingId: number) => {
  queryClient.setQueriesData<PaginatedListResponse<ShipmentOnboardingPacking>>(
    { queryKey: PACKING_SELECTOR_KEY },
    (page) => {
      if (!page || !page.results.some(({ id }) => id === packingId)) return page;
      return {
        ...page,
        count: Math.max(0, page.count - 1),
        results: page.results.filter(({ id }) => id !== packingId),
      };
    },
  );
  void queryClient.invalidateQueries({ queryKey: PACKING_SELECTOR_KEY, refetchType: "none" });
};
