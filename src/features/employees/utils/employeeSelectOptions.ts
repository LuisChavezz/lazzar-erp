import type { EmployeeSelectorItem } from "../interfaces/employee-selector.interface";

/** Opción de un `<select>` de empleado. */
export interface EmployeeSelectOption {
  id: number;
  label: string;
}

type NamedEmployee = Pick<EmployeeSelectorItem, "id" | "nombre_completo" | "activo">;

/** Nombre del empleado, con " (inactivo)" si está dado de baja. */
export const getEmployeeOptionLabel = (employee: Pick<NamedEmployee, "nombre_completo" | "activo">) =>
  employee.activo ? employee.nombre_completo : `${employee.nombre_completo} (inactivo)`;

/**
 * Opciones del selector de empleado de un formulario: los ACTIVOS (la página
 * del selector con `activo=true`), más el valor guardado al editar aunque ya
 * no esté entre ellos —dado de baja, o fuera de la página cargada—, para no
 * perder el vínculo. El guardado va primero, resuelto por `?ids=` en
 * `resolvedById`; si el backend no lo devolvió, `Empleado #N`.
 */
export const buildActiveEmployeeOptions = (
  activeEmployees: readonly NamedEmployee[],
  currentId: number | null | undefined,
  resolvedById: ReadonlyMap<number, NamedEmployee>,
): EmployeeSelectOption[] => {
  const options = activeEmployees
    .filter((employee) => employee.activo)
    .map((employee) => ({ id: employee.id, label: employee.nombre_completo }));

  if (currentId && currentId > 0 && !options.some((option) => option.id === currentId)) {
    const current = resolvedById.get(currentId);
    options.unshift({
      id: currentId,
      label: current ? getEmployeeOptionLabel(current) : `Empleado #${currentId}`,
    });
  }

  return options;
};
