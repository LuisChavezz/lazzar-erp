import type { PositionSelectorItem } from "../interfaces/position-selector.interface";

/** Opción de un `<select>` de puesto. */
export interface PositionSelectOption {
  id: number;
  nombre: string;
}

type NamedPosition = Pick<PositionSelectorItem, "id" | "nombre" | "activo">;

/**
 * Opciones del selector de puesto de un formulario: los ACTIVOS (la página del
 * selector con `activo=true`), más el guardado al editar aunque ya no esté
 * entre ellos —desactivado, o fuera de la página cargada—, para no perder el
 * vínculo. El guardado va primero, resuelto por `?ids=` en `resolvedById`
 * (con " (inactivo)" si lo está); si el backend no lo devolvió, `Puesto #N`.
 */
export const buildActivePositionOptions = (
  activePositions: readonly NamedPosition[],
  currentId: number | null | undefined,
  resolvedById: ReadonlyMap<number, NamedPosition>,
): PositionSelectOption[] => {
  const options = activePositions
    .filter((position) => position.activo)
    .map((position) => ({ id: position.id, nombre: position.nombre }));

  if (currentId && currentId > 0 && !options.some((option) => option.id === currentId)) {
    const current = resolvedById.get(currentId);
    options.unshift({
      id: currentId,
      nombre: current
        ? current.activo
          ? current.nombre
          : `${current.nombre} (inactivo)`
        : `Puesto #${currentId}`,
    });
  }

  return options;
};
