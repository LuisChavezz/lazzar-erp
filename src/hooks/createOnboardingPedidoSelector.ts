import type { QueryKey } from "@tanstack/react-query";
import {
  createCatalogSelectorHooks,
  WMS_SELECTOR_FRESHNESS,
} from "@/src/hooks/createCatalogSelectorHooks";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import { toCatalogSelectorQuery, type CatalogSelectorParams } from "@/src/utils/catalogSelectorQuery";
import type { OnboardingPedidoSelectorRow } from "@/src/features/orders/interfaces/onboarding-pedido-selector.interface";

interface OnboardingPedidoSelectorConfig<TRow extends OnboardingPedidoSelectorRow> {
  /**
   * Prefijo de las consultas: el del onboarding del módulo
   * (`["embroidery-onboarding"]`, `["picking-onboarding", null]`…). Así lo que
   * ya invalida ese prefijo —programar, retener, crear o cancelar— también
   * relee el selector.
   */
  prefix: QueryKey;
  /** Petición a `onboarding/pedidos/` (siempre paginada). */
  fetcher: (params: CatalogSelectorParams) => Promise<PaginatedListResponse<TRow>>;
  /** Base de los `toastId` (uno por hook). */
  toastPrefix: string;
}

/**
 * Hooks del selector de pedidos de un onboarding (`onboarding/pedidos/`,
 * EC-1096) sobre `createCatalogSelectorHooks`: búsqueda en el servidor, conteo
 * y resolución por `ids` de lo ya elegido.
 *
 * Frescura de los selectores WMS (`WMS_SELECTOR_FRESHNESS`): los pedidos
 * elegibles y su saldo cambian con lo que hacen otros usuarios, así que la
 * búsqueda se relee al abrir si tiene más de 10 s y la resolución por `ids`
 * siempre al montarse (decide si se puede avanzar con lo elegido).
 *
 * A diferencia de los `selector/` de WMS, aquí `ids` SÍ salta la elegibilidad:
 * lo ya elegido regresa con `elegible: false` si dejó de poderse elegir. Solo
 * no regresa si salió del alcance o se dio de baja.
 */
export function createOnboardingPedidoSelector<TRow extends OnboardingPedidoSelectorRow>({
  prefix,
  fetcher,
  toastPrefix,
}: OnboardingPedidoSelectorConfig<TRow>) {
  const selector = createCatalogSelectorHooks<TRow, CatalogSelectorParams>({
    queryKey: (params) => [...prefix, "pedidos-selector", toCatalogSelectorQuery(params)],
    fetcher,
    toastIds: {
      search: `${toastPrefix}-pedidos-search-refetch-error`,
      total: `${toastPrefix}-pedidos-total-refetch-error`,
      byIds: `${toastPrefix}-pedidos-by-ids-refetch-error`,
    },
    searchErrorMessage:
      "No se pudo actualizar la búsqueda de pedidos. Mostrando los resultados anteriores.",
    freshness: WMS_SELECTOR_FRESHNESS,
  });

  return {
    /** Buscador del diálogo: `search`, `results`, `total`, `isSearching`… */
    useSearchField: () => {
      const { items, ...rest } = selector.useSearchField();
      return { ...rest, results: items };
    },
    /** ¿Hay algún pedido elegible? (una página de una fila). */
    useTotal: () => selector.useTotal(),
    /** El pedido ya elegido, por `ids` (`pedidoId <= 0` = ninguno, sin consulta). */
    useById: (pedidoId: number) => selector.useByIds(pedidoId > 0 ? [pedidoId] : []),
  };
}
