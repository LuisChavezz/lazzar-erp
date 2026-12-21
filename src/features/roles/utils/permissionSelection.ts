import { plural } from "@/src/utils/plural";
import type { Permission } from "../../permissions/interfaces/permission.interface";

type PermissionId = Permission["id"];

/** Lo que el usuario cambió: id del permiso → si lo quiere marcado. */
export type PermissionChanges = ReadonlyMap<PermissionId, boolean>;

/**
 * La selección: los cambios del usuario sobre la última lista cargada. Son
 * estados deseados y no inversiones, así que un permiso que la lista nueva ya
 * trae como el usuario lo quería se queda así.
 */
export const applyPermissionChanges = (
  assignedIds: readonly PermissionId[],
  changes: PermissionChanges,
): PermissionId[] => {
  const selected = new Set(assignedIds);
  changes.forEach((isSelected, id) => {
    if (isSelected) selected.add(id);
    else selected.delete(id);
  });
  return [...selected];
};

/**
 * Anota un cambio del usuario. Dejar un permiso como está en la lista cargada
 * NO es un cambio: marcar y desmarcar no debe quitar ese permiso si después lo
 * agrega otra persona.
 */
export const withPermissionChange = (
  changes: PermissionChanges,
  assignedIds: readonly PermissionId[],
  id: PermissionId,
  isSelected: boolean,
): PermissionChanges => {
  const next = new Map(changes);
  if (assignedIds.includes(id) === isSelected) next.delete(id);
  else next.set(id, isSelected);
  return next;
};

export interface PermissionSelectionCount {
  /** Todos los marcados: lo que se envía al guardar. */
  total: number;
  /** Marcados del catálogo que la búsqueda no muestra. */
  hiddenBySearch: number;
}

/**
 * Cuenta los permisos marcados y cuántos oculta la búsqueda. Un id que no está
 * en el catálogo se envía igual, así que suma al total, pero no lo oculta la
 * búsqueda: no aparecería ni al limpiarla.
 */
export const countPermissionSelection = (
  selectedIds: readonly PermissionId[],
  catalog: readonly Pick<Permission, "id">[],
  visible: readonly Pick<Permission, "id">[],
): PermissionSelectionCount => {
  const selected = new Set(selectedIds);
  const visibleIds = new Set(visible.map(({ id }) => id));
  return {
    total: selected.size,
    hiddenBySearch: catalog.filter(({ id }) => selected.has(id) && !visibleIds.has(id)).length,
  };
};

/** "12 permisos seleccionados, 9 fuera de la búsqueda". */
export const permissionSelectionLabel = ({
  total,
  hiddenBySearch,
}: PermissionSelectionCount): string => {
  if (total === 0) return "Ningún permiso seleccionado";
  const selected = `${total} ${plural(total, "permiso seleccionado", "permisos seleccionados")}`;
  return hiddenBySearch > 0 ? `${selected}, ${hiddenBySearch} fuera de la búsqueda` : selected;
};
