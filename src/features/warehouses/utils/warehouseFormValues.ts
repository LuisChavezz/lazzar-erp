import type { Branch } from "@/src/features/branches/interfaces/branch.interface";
import type { Warehouse, WarehousePatch } from "../interfaces/warehouse.interface";
import type { WarehouseFormValues } from "../schemas/warehouse.schema";

/**
 * Valor de la opción deshabilitada "Seleccionar..." del select de sucursal. No
 * es un respaldo: el schema (`min(1)`) lo rechaza y obliga a elegir una.
 */
export const NO_BRANCH = 0;

/**
 * Valores con que arranca la EDICIÓN. Salen solo del almacén: su sucursal nunca
 * se sustituye, esté o no en la lista cargada (EC-1160).
 */
export const warehouseEditValues = (
  warehouse: Pick<Warehouse, "sucursal" | "codigo" | "nombre">,
): WarehouseFormValues => ({
  // La columna admite `null` en el backend: sin sucursal hay que elegir una.
  sucursal: warehouse.sucursal ?? NO_BRANCH,
  codigo: warehouse.codigo,
  nombre: warehouse.nombre,
});

/**
 * Solo los campos que cambiaron respecto a como se ABRIÓ el formulario. Lo que
 * no se tocó no viaja, así que una fila vieja no regresa lo que otra persona
 * haya cambiado entretanto (p. ej. la sucursal).
 */
export const diffWarehouseValues = (
  original: WarehouseFormValues,
  next: WarehouseFormValues,
): WarehousePatch => {
  const changes: WarehousePatch = {};
  if (next.sucursal !== original.sucursal) changes.sucursal = next.sucursal;
  if (next.codigo !== original.codigo) changes.codigo = next.codigo;
  if (next.nombre !== original.nombre) changes.nombre = next.nombre;
  return changes;
};

export interface BranchSelectOption {
  value: number;
  label: string;
}

/**
 * Opciones del select de sucursal: las de la lista más las de `keepIds` (la
 * elegida y la original del almacén) que la lista no traiga. Un `<select>` cuyo
 * valor no está entre sus opciones muestra OTRA, así que la vigente siempre
 * tiene la suya.
 *
 * "(no disponible)" solo con la lista cargada (`hasLoaded`): mientras carga o si
 * falló, aún no se sabe.
 */
export const branchSelectOptions = (
  branches: readonly Pick<Branch, "id" | "codigo" | "nombre">[],
  hasLoaded: boolean,
  keepIds: readonly number[],
): BranchSelectOption[] => {
  const options = branches.map((branch) => ({
    value: branch.id,
    label: `${branch.codigo} - ${branch.nombre}`,
  }));
  for (const id of new Set(keepIds)) {
    if (id === NO_BRANCH || branches.some((branch) => branch.id === id)) continue;
    options.push({ value: id, label: `Sucursal #${id}${hasLoaded ? " (no disponible)" : ""}` });
  }
  return options;
};
