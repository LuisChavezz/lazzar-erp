import { useState } from "react";
import { keepPreviousData, type QueryKey } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { useServerSearchTerm } from "@/src/hooks/useServerSearchTerm";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import {
  CATALOG_SELECTOR_DEBOUNCE_MS,
  CATALOG_SELECTOR_MAX_IDS,
  CATALOG_SELECTOR_PAGE_SIZE,
} from "@/src/utils/catalogSelectorQuery";

/** Parámetros mínimos de un selector de catálogo paginado (`q`, `limit`, `offset`, `ids`). */
interface CatalogSelectorBaseParams {
  q?: string;
  ids?: readonly number[];
  limit?: number;
  offset?: number;
}

/** Filtros de una búsqueda: los parámetros del selector sin paginación ni `ids`. */
export type CatalogSearchFilters<TParams extends CatalogSelectorBaseParams> = Omit<
  TParams,
  "ids" | "limit" | "offset"
>;

interface CatalogSelectorHooksConfig<TItem extends { id: number }, TParams extends CatalogSelectorBaseParams> {
  /** Llave de la consulta para unos parámetros (con su prefijo de recurso). */
  queryKey: (params: TParams) => QueryKey;
  /** Petición al selector (siempre paginada: `{count, next, previous, results}`). */
  fetcher: (params: TParams) => Promise<PaginatedListResponse<TItem>>;
  /** `toastId` del refetch fallido de la búsqueda, del conteo y de `useByIds` (uno por hook). */
  toastIds: { search: string; total: string; byIds?: string };
  /** Copia del toast cuando falla el refetch de una búsqueda ya cargada. */
  searchErrorMessage: string;
  /**
   * OPCIONAL. Frescura de las consultas, para selectores cuyos candidatos cambian
   * con lo que hacen otros usuarios (los de WMS, EC-996). `search` aplica a la
   * búsqueda y al conteo; `byIds`, a `useByIds`. Sin la opción se usan los
   * defaults del `QueryClient` (15 min), como hasta ahora.
   */
  freshness?: {
    search?: SelectorQueryFreshness;
    byIds?: SelectorQueryFreshness;
  };
}

/** `staleTime` y `refetchOnMount` de una consulta del selector. */
export interface SelectorQueryFreshness {
  staleTime: number;
  refetchOnMount: boolean | "always";
}

/**
 * Frescura de los selectores de documentos WMS (`pickings/selector/`,
 * `packings/selector/`): otros usuarios crean y consumen candidatos, así que la
 * búsqueda se relee al abrir si tiene más de 10 s (como los catálogos que
 * reemplaza), y la confirmación por `ids` de lo ya elegido se relee SIEMPRE al
 * montarse: decide si se puede avanzar con ello.
 */
export const WMS_SELECTOR_FRESHNESS = {
  search: { staleTime: 10_000, refetchOnMount: true },
  byIds: { staleTime: 0, refetchOnMount: "always" },
} as const satisfies CatalogSelectorHooksConfig<{ id: number }, CatalogSelectorBaseParams>["freshness"];

/**
 * Los tres hooks de un selector de catálogo ligero (EC-886): búsqueda en el
 * servidor, buscador con su término debounced y conteo de una fila. Los
 * comparten productos y variantes; cada catálogo pone su llave, su petición y
 * sus `toastId`.
 *
 * - `useSearch(filters, { enabled })`: una página de `CATALOG_SELECTOR_PAGE_SIZE`
 *   coincidencias (`items`) y su `total`. El término DEBE llegar debounced: cada
 *   valor es una petición. `keepPreviousData` conserva lo pintado mientras
 *   llega la siguiente búsqueda (solo con la consulta habilitada: v5 aplicaría
 *   el placeholder también a una deshabilitada).
 * - `useSearchField(filters, { enabled })`: el texto tecleado (`search`), el
 *   término que viaja (`term`), la búsqueda e `isSearching` (lo pintado es de la
 *   búsqueda anterior). Lo que esperan las props de `ServerSearchSelectList`.
 * - `useTotal(filters)`: ¿cuántas filas elegibles hay? Una página de UNA fila;
 *   lo que cuenta es `total` (`undefined` mientras carga o si falló).
 * - `useByIds(ids)`: resuelve por `?ids=` lo ya elegido (sin `limit`, todo en
 *   una página). `itemsById` trae lo que el backend devolvió; `isResolved` dice
 *   que ya respondió, así que un id ausente de `itemsById` con `isResolved` es
 *   uno que el selector ya no ofrece (en los de WMS, `ids` NO salta las
 *   exclusiones: dejó de ser candidato). Sin ids no consulta. Los ids se
 *   ordenan, se quitan repetidos y no positivos (la llave no depende del orden)
 *   y se recortan a `CATALOG_SELECTOR_MAX_IDS`, el tope del backend.
 *   `isFetching` dice que la confirmación sigue en camino (con `freshness.byIds`
 *   que relee al montarse, lo pintado puede ser la respuesta anterior).
 *
 * Un 4xx no se reintenta (`retryUnlessClientError`).
 */
export function createCatalogSelectorHooks<TItem extends { id: number }, TParams extends CatalogSelectorBaseParams>({
  queryKey,
  fetcher,
  toastIds,
  searchErrorMessage,
  freshness,
}: CatalogSelectorHooksConfig<TItem, TParams>) {
  const useSearch = (
    filters: CatalogSearchFilters<TParams>,
    { enabled = true }: { enabled?: boolean } = {},
  ) => {
    const params = { ...filters, limit: CATALOG_SELECTOR_PAGE_SIZE } as TParams;
    const { data, hasLoaded, isInitialError, error, isFetching, isPlaceholderData, refetch } =
      useGuardedQuery(
        {
          queryKey: queryKey(params),
          queryFn: () => fetcher(params),
          retry: retryUnlessClientError,
          enabled,
          placeholderData: enabled ? keepPreviousData : undefined,
          ...freshness?.search,
        },
        { toastId: toastIds.search, errorMessage: searchErrorMessage },
      );

    return {
      items: data?.results ?? [],
      total: data?.count ?? 0,
      /** Hay resultados que pintar (de esta búsqueda o, mientras llega, de la anterior). */
      hasResults: data !== undefined,
      hasLoaded,
      isInitialError,
      error,
      isFetching,
      isPlaceholderData,
      refetch,
    };
  };

  const useSearchField = (
    filters: Omit<CatalogSearchFilters<TParams>, "q"> = {} as Omit<CatalogSearchFilters<TParams>, "q">,
    { enabled = true }: { enabled?: boolean } = {},
  ) => {
    const [search, setSearch] = useState("");
    const { term, isDebouncing } = useServerSearchTerm(search, CATALOG_SELECTOR_DEBOUNCE_MS);
    const query = useSearch({ ...filters, q: term } as CatalogSearchFilters<TParams>, { enabled });
    const isSearching = query.isPlaceholderData || isDebouncing;
    return { search, setSearch, term, isSearching, ...query };
  };

  const useTotal = (filters: Omit<CatalogSearchFilters<TParams>, "q"> = {} as Omit<CatalogSearchFilters<TParams>, "q">) => {
    const params = { ...filters, limit: 1 } as TParams;
    const { data, isLoading, isInitialError, error, refetch } = useGuardedQuery(
      {
        queryKey: queryKey(params),
        queryFn: () => fetcher(params),
        retry: retryUnlessClientError,
        ...freshness?.search,
      },
      { toastId: toastIds.total },
    );
    return { total: data?.count, isLoading, isInitialError, error, refetch };
  };

  const useByIds = (
    ids: readonly number[],
    filters: Omit<CatalogSearchFilters<TParams>, "q"> = {} as Omit<CatalogSearchFilters<TParams>, "q">,
  ) => {
    const uniqueIds = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))]
      .sort((a, b) => a - b)
      .slice(0, CATALOG_SELECTOR_MAX_IDS);
    const params = { ...filters, ids: uniqueIds } as unknown as TParams;
    const { data, isLoading, isFetching, isInitialError, error, refetch } = useGuardedQuery(
      {
        queryKey: queryKey(params),
        queryFn: () => fetcher(params),
        retry: retryUnlessClientError,
        enabled: uniqueIds.length > 0,
        ...freshness?.byIds,
      },
      { toastId: toastIds.byIds ?? `${toastIds.search}-by-ids` },
    );

    return {
      itemsById: new Map((data?.results ?? []).map((item) => [item.id, item])),
      isResolved: data !== undefined,
      isLoading,
      isFetching,
      isInitialError,
      error,
      refetch,
    };
  };

  return { useSearch, useSearchField, useTotal, useByIds };
}
