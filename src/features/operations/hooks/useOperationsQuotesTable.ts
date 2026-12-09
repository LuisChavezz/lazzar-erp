"use client";

import { useSearchParams } from "next/navigation";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { useServerTable, type ServerTableRequest } from "@/src/hooks/useServerTable";
import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import type { OperationsQuote } from "../interfaces/operations-quote.interface";
import { getOperationsQuoteFilterOptions, getOperationsQuotesPage } from "../services/actions";
import {
  operationsQuotesDefinitionFor,
  toOperationsQuotesApiParams,
} from "../utils/operationsQuoteListParams";
import { operationsQuotesQueryKey } from "./useOperationsQuotes";

// A nivel de módulo: una referencia estable entre renders.
const operationsQuotesAdapter = limitOffsetAdapter<OperationsQuote>();

/** `mesa-control/opciones/`: bajo el prefijo de Mesa, así que las acciones lo refrescan. */
export const operationsQuoteFilterOptionsQueryKey = [...operationsQuotesQueryKey, "opciones"] as const;

/** Traduce los criterios de la URL antes de pedir (también al exportar por páginas). */
const fetchOperationsQuotesPage = (params: ServerTableRequest) =>
  getOperationsQuotesPage(toOperationsQuotesApiParams(params));

/**
 * Listado de cotizaciones de Mesa de Control en MODO SERVIDOR (EC-1073):
 * filtros, búsqueda, orden y página viven en la URL (`useServerTable`), así
 * que la página que lo monta lo envuelve en `<Suspense>`.
 *
 * - **Llave**: `["operations-quotes", "list", params]`, bajo el MISMO prefijo
 *   que el listado completo del dashboard: toda acción o notificación que hoy
 *   invalida `["operations-quotes"]` relee también esta tabla.
 * - **Rango de importe**: solo con UNA moneda real elegida. La definición se
 *   elige con la moneda de la URL (`operationsQuotesDefinitionFor`); sin ella
 *   el rango es inválido, no se envía y la URL canónica lo borra. Cambiar a
 *   otra moneda conserva el rango.
 */
export const useOperationsQuotesTable = () => {
  const searchParams = useSearchParams();
  const definition = operationsQuotesDefinitionFor(searchParams.get("moneda"));
  return useServerTable({
    definition,
    // `useServerTable` le agrega `"list"` y los parámetros de la página.
    queryKey: operationsQuotesQueryKey,
    queryFn: fetchOperationsQuotesPage,
    adapter: operationsQuotesAdapter,
    toastId: "operations-quotes-table-refetch-error",
    refetchErrorMessage:
      "No se pudieron actualizar las cotizaciones. Se muestran los datos anteriores.",
    loadErrorMessage: "No se pudieron cargar las cotizaciones.",
    cacheDefaultView: true,
    // Quita de la URL lo que la definición vigente no acepta: un
    // `rango_importe` sin moneda real no se queda como filtro fantasma.
    canonicalUrl: {},
  });
};

/**
 * Catálogos de los filtros de cliente, vendedor y moneda (`opciones/`) de
 * todo el listado; no reaccionan a los filtros. Los consumen los ENCABEZADOS,
 * no la factoría de columnas: la tabla solo tiene una página.
 */
export const useOperationsQuoteFilterOptions = () =>
  useGuardedQuery(
    {
      queryKey: operationsQuoteFilterOptionsQueryKey,
      queryFn: getOperationsQuoteFilterOptions,
    },
    {
      toastId: "operations-quote-filter-options-refetch-error",
      errorMessage: "No se pudieron actualizar las opciones de los filtros.",
    },
  );
