import {
  createCatalogSelectorHooks,
  type CatalogSearchFilters,
} from "@/src/hooks/createCatalogSelectorHooks";
import { toCatalogSelectorQuery } from "@/src/utils/catalogSelectorQuery";
import { getUserSelector } from "../services/actions";
import type { UserSelectorItem, UserSelectorParams } from "../interfaces/user.interface";

/**
 * Llave de `GET /usuarios/selector/`. Cuelga del prefijo `["users"]` que ya
 * invalidan las mutaciones de usuarios; el segmento `"selector"` la separa del
 * listado (`["users"]`). Parámetros normalizados: dos búsquedas iguales
 * comparten llave.
 */
export const userSelectorQueryKey = (params: UserSelectorParams) =>
  ["users", "selector", toCatalogSelectorQuery(params)] as const;

export type UserSearchFilters = CatalogSearchFilters<UserSelectorParams>;

const userSelector = createCatalogSelectorHooks<UserSelectorItem, UserSelectorParams>({
  queryKey: userSelectorQueryKey,
  fetcher: getUserSelector,
  toastIds: {
    search: "user-search-refetch-error",
    total: "user-total-refetch-error",
    byIds: "users-by-ids-refetch-error",
  },
  searchErrorMessage:
    "No se pudo actualizar la búsqueda de usuarios. Mostrando los resultados anteriores.",
});

/**
 * Buscador de un selector de usuarios (con `es_vendedor: true`, de vendedores):
 * el texto tecleado (`search`), su consulta debounced e `isSearching`.
 */
export const useUserSearchField = (
  filters: Omit<UserSearchFilters, "q"> = {},
  options: { enabled?: boolean } = {},
) => {
  const { items, ...field } = userSelector.useSearchField(filters, options);
  return { users: items, ...field };
};

/**
 * Resuelve usuarios YA elegidos por su id (`?ids=`), también inactivos, de la
 * empresa activa (sin `es_vendedor`: un vendedor histórico se resuelve aunque
 * ya no lo sea). Un id que no llega falta en `usersById` con `isResolved`.
 */
export const useUsersByIds = (ids: readonly number[]) => {
  const { itemsById, ...query } = userSelector.useByIds(ids);
  return { usersById: itemsById, ...query };
};
