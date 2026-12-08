import {
  DIGITAL_STOCK_ALL_BRANCHES,
  type DigitalStockFilterValues,
  type DigitalStockSucursalFilter,
} from "../constants/digitalStockTable";

/**
 * Parámetros validados de la lista → los que se envían al backend:
 * `sucursal=todas` es solo de la URL y se quita (sin `sucursal`, el backend
 * suma todas las sucursales de la empresa).
 */
export const digitalStockRequest = <T extends Record<string, string | number>>(params: T): T => {
  if (params.sucursal !== DIGITAL_STOCK_ALL_BRANCHES) return params;
  const rest: Record<string, string | number> = { ...params };
  delete rest.sucursal;
  return rest as T;
};

/** Id de la sucursal filtrada, o `undefined` para "todas" (con o sin `?sucursal=todas`). */
export const digitalStockSucursalId = (
  value: DigitalStockSucursalFilter | undefined,
): number | undefined => (typeof value === "number" ? value : undefined);

/**
 * Sucursal por defecto del stock digital (EC-1069): la del workspace, como
 * preselección EDITABLE.
 *
 * - Con `sucursal` en la URL (un id o `todas`) manda la URL: no hay nada que
 *   preseleccionar (`applyId: null`, `pending: false`).
 * - Sin ella, mientras se resuelve la sucursal del workspace la lista espera
 *   (`pending`), para no consultar toda la empresa y enseguida otra vez.
 * - Resuelta: con sucursal válida se aplica (`applyId`); sin ella (`null`,
 *   "continuar sin sucursal" o la lista de sucursales falló) queda como
 *   siempre, toda la empresa.
 */
export const resolveDigitalStockDefaultBranch = ({
  sucursal,
  branchId,
  isBranchLoading,
}: {
  sucursal: DigitalStockSucursalFilter | undefined;
  branchId: number | null;
  isBranchLoading: boolean;
}): { pending: boolean; applyId: number | null } => {
  if (sucursal !== undefined) return { pending: false, applyId: null };
  if (isBranchLoading) return { pending: true, applyId: null };
  return { pending: branchId !== null, applyId: branchId };
};

/**
 * ¿La lista está en su vista por defecto? Sin búsqueda ni más filtros que la
 * sucursal, y esta es la preseleccionada (o "todas" cuando no hay sucursal por
 * defecto). Decide si se ofrece "Limpiar filtros": la preselección sola no es
 * un filtro que el usuario tenga que quitar.
 */
export const isDigitalStockDefaultView = (
  filters: DigitalStockFilterValues,
  search: string,
  defaultBranchId: number | null,
): boolean => {
  if (search !== "") return false;
  const { sucursal, ...rest } = filters;
  if (Object.values(rest).some((value) => value !== undefined)) return false;
  return defaultBranchId === null
    ? digitalStockSucursalId(sucursal) === undefined
    : sucursal === defaultBranchId;
};

/**
 * Query de la URL con la sucursal por defecto escrita y TODO lo demás intacto
 * (página, tamaño, filtros, `?from=`): la preselección no es un cambio de
 * filtro del usuario, así que no vuelve a la página 1.
 */
export const withDefaultBranchQuery = (search: string, branchId: number): string => {
  const query = new URLSearchParams(search);
  query.set("sucursal", String(branchId));
  return query.toString();
};
