/**
 * Clave de un catálogo SAT (prod-serv, unidades) tal como la pintan los
 * selectores con búsqueda en el servidor (EC-1041). Cada catálogo tiene su PK
 * (`id_sat_prodserv`, `id_sat_unidad`); su servicio la traduce a `id` para
 * que la usen los hooks de `createCatalogSelectorHooks`.
 */
export interface SatCodeOption {
  id: number;
  codigo: string;
  descripcion: string;
}

/** "01010101 - No existe en el catálogo": el texto con que se muestra una clave. */
export const satCodeLabel = (option: Pick<SatCodeOption, "codigo" | "descripcion">) =>
  `${option.codigo} - ${option.descripcion}`;
