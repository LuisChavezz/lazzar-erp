import type { Branch } from "../interfaces/branch.interface";

/**
 * Valor de la opción deshabilitada "Seleccionar..." del select de sucursal. No
 * es un respaldo: el schema (`min(1)`) lo rechaza y obliga a elegir una.
 */
export const NO_BRANCH = 0;

export interface BranchSelectOption {
  value: number;
  label: string;
}

/**
 * Opciones del select de sucursal: las de la lista más las de `keepIds` (la
 * elegida y la original del registro) que la lista no traiga. Un `<select>` cuyo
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
