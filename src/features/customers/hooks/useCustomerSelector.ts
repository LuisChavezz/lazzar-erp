import {
  createCatalogSelectorHooks,
  type CatalogSearchFilters,
} from "@/src/hooks/createCatalogSelectorHooks";
import { toCatalogSelectorQuery } from "@/src/utils/catalogSelectorQuery";
import { getCustomerSelector } from "../services/actions";
import type {
  CustomerSelectorItem,
  CustomerSelectorParams,
} from "../interfaces/customer-selector.interface";

/**
 * Llave de `GET /terceros/clientes/selector/`. Cuelga del prefijo
 * `["customers"]` que ya invalidan las mutaciones de clientes; el segmento
 * `"selector"` la separa del catálogo (`["customers"]` exacto) y de la tabla
 * (`["customers", "list", …]`). Parámetros normalizados: dos búsquedas iguales
 * comparten llave.
 */
export const customerSelectorQueryKey = (params: CustomerSelectorParams) =>
  ["customers", "selector", toCatalogSelectorQuery(params)] as const;

export type CustomerSearchFilters = CatalogSearchFilters<CustomerSelectorParams>;

const customerSelector = createCatalogSelectorHooks<CustomerSelectorItem, CustomerSelectorParams>({
  queryKey: customerSelectorQueryKey,
  fetcher: getCustomerSelector,
  toastIds: {
    search: "customer-search-refetch-error",
    total: "customer-total-refetch-error",
    byIds: "customers-by-ids-refetch-error",
  },
  searchErrorMessage:
    "No se pudo actualizar la búsqueda de clientes. Mostrando los resultados anteriores.",
});

/**
 * Buscador de un selector de clientes: el texto tecleado (`search`), su
 * consulta debounced e `isSearching`. Lo que esperan las props de
 * `ServerSearchPickerDialogContent`.
 */
export const useCustomerSearchField = (
  filters: Omit<CustomerSearchFilters, "q"> = {},
  options: { enabled?: boolean } = {},
) => {
  const { items, ...field } = customerSelector.useSearchField(filters, options);
  return { customers: items, ...field };
};

/**
 * Resuelve clientes YA elegidos por su id (`?ids=`), también dados de baja,
 * dentro del alcance del usuario. Un id que no llega (fuera de alcance o
 * inexistente) falta en `customersById` con `isResolved` en `true`.
 */
export const useCustomersByIds = (ids: readonly number[]) => {
  const { itemsById, ...query } = customerSelector.useByIds(ids);
  return { customersById: itemsById, ...query };
};
