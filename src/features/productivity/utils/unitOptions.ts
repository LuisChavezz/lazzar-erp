import type { UnitOfMeasure } from "@/src/features/units-of-measure/interfaces/unit-of-measure.interface";
import type { Productivity } from "../interfaces/productivity.interface";

interface SelectOption {
  id: number;
  label: string;
}

/**
 * Opciones de unidad de medida: el catálogo solo lista ACTIVAS. Al editar, la
 * unidad guardada que no está en él (desactivada) se conserva con el nombre que
 * trae el propio registro.
 */
export const buildUnitOptions = (
  units: readonly UnitOfMeasure[],
  saved?: Pick<Productivity, "meta_unidad" | "meta_unidad_nombre"> | null,
): SelectOption[] => {
  const options = units
    .filter((unit) => unit.activo)
    .map((unit) => ({ id: unit.id, label: `${unit.nombre} (${unit.clave})` }));

  if (saved && !options.some((option) => option.id === saved.meta_unidad)) {
    options.unshift({ id: saved.meta_unidad, label: saved.meta_unidad_nombre });
  }

  return options;
};
