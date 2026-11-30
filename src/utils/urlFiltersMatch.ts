import {
  readServerTableState,
  serializeServerTableFilters,
  type ServerTableDefinition,
  type ServerTableFilterParams,
  type ServerTableFilterValues,
} from "./serverTableParams";

/**
 * ¿Los filtros de `search` (la query del navegador, `window.location.search`)
 * son los mismos que `filters`? Para una lista con `useUrlFilters` que exporta
 * las filas de la tabla: la URL cambia un instante antes que el render, y un
 * clic en ese instante exportaría las filas del filtro anterior. Lee la query
 * con la definición, así que un valor inválido cuenta como ausente y los
 * parámetros ajenos no importan.
 */
export const urlFiltersMatch = <P extends ServerTableFilterParams>(
  definition: ServerTableDefinition<P>,
  filters: ServerTableFilterValues<P>,
  search: string,
): boolean => {
  const query = new URLSearchParams(search);
  const current = readServerTableState(definition, (key) => query.get(key)).filters;
  // `serializeServerTableFilters` recorre las claves en el orden de la
  // definición, así que el texto es comparable.
  const serialize = (values: ServerTableFilterValues<P>) =>
    JSON.stringify(serializeServerTableFilters(definition, values));
  return serialize(current) === serialize(filters);
};
