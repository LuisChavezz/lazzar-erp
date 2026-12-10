import { createCatalogSelectorHooks } from "@/src/hooks/createCatalogSelectorHooks";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { toCatalogSelectorQuery } from "@/src/utils/catalogSelectorQuery";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import type { SatCodeOption } from "../interfaces/sat-code-option.interface";
import {
  getSatCode,
  searchSatCodes,
  type SatCodeCatalog,
  type SatCodeSearchParams,
} from "../services/satCodeCatalog";

interface SatCodeHooksConfig extends SatCodeCatalog {
  /** Prefijo de las llaves de consulta (el mismo que el listado de Configuración, p. ej. `"sat-prodserv-codes"`). */
  queryKeyPrefix: string;
  /** Sustantivo en plural para el toast de una búsqueda fallida ("claves de producto"). */
  noun: string;
}

/**
 * Hooks de un catálogo SAT sin precargarlo (EC-1041):
 *
 * - `useSearchField()`: buscador con búsqueda en el servidor, lo que espera
 *   `SatCodeSelectorContent` (ver `createCatalogSelectorHooks`).
 * - `useCode(id)`: la clave YA guardada en un registro, para mostrarla sin
 *   descargar el catálogo. Sin id (`null` o `0`) no consulta. Un 404 es
 *   definitivo (`isNotFound`): la clave se dio de baja o no existe. Otro fallo
 *   es `isInitialError`, con `retry` / `isRetrying` para el "Reintentar".
 *
 * Las llaves cuelgan de `[prefijo, "selector" | "detail", …]` y no chocan con
 * las del listado de Configuración (`[prefijo, "table", …]`, `useSatCodeTable`).
 * Son catálogos de solo lectura: nada las invalida.
 */
export function createSatCodeHooks({ queryKeyPrefix, noun, ...catalog }: SatCodeHooksConfig) {
  const selector = createCatalogSelectorHooks<SatCodeOption, SatCodeSearchParams>({
    queryKey: (params) => [queryKeyPrefix, "selector", toCatalogSelectorQuery(params)],
    fetcher: (params) => searchSatCodes(catalog, params),
    toastIds: {
      search: `${queryKeyPrefix}-search-refetch-error`,
      total: `${queryKeyPrefix}-total-refetch-error`,
    },
    searchErrorMessage: `No se pudo actualizar la búsqueda de ${noun}. Mostrando los resultados anteriores.`,
  });

  const useSearchField = () => {
    const { items, ...field } = selector.useSearchField();
    return { ...field, results: items };
  };

  const useCode = (id: number | null) => {
    const enabled = id !== null && id > 0;
    const { data, isLoading, isFetching, isInitialError, isDefinitiveError, refetch } = useGuardedQuery(
      {
        queryKey: [queryKeyPrefix, "detail", id],
        queryFn: () => getSatCode(catalog, id as number),
        retry: retryUnlessClientError,
        enabled,
      },
      { toastId: `${queryKeyPrefix}-detail-refetch-error`, isDefinitiveError: isNotFoundError },
    );
    return {
      code: enabled ? data : undefined,
      isLoading: enabled && isLoading,
      isInitialError: enabled && isInitialError,
      isNotFound: enabled && isDefinitiveError,
      /** Un reintento tras `isInitialError` está en camino. */
      isRetrying: enabled && isInitialError && isFetching,
      retry: () => {
        if (enabled) void refetch();
      },
    };
  };

  return { useSearchField, useCode };
}
