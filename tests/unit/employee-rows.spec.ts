import { expect, test } from "@playwright/test";
import { getStaleEmployeeDialogNotice } from "@/src/features/employees/utils/employeeRows";
import { EMPLOYEE_HEADER_FILTERS, getColumns } from "@/src/features/employees/components/EmployeeColumns";
import { buildDistinctFilterOptions } from "@/src/utils/columnFilterOptions";
import type { Employee } from "@/src/features/employees/interfaces/employee.interface";

/**
 * Pruebas unitarias de EC-623 sobre el listado de empleados: la regla con que
 * un diálogo de fila (desactivar/reactivar) se cierra con aviso cuando el
 * empleado cambia por fuera, y que la celda y el filtro de cada FK lean el
 * mismo nombre de la respuesta (EC-1036). Funciones puras; no se renderiza nada.
 */

const employee = (id: number, overrides: Partial<Employee> = {}): Employee =>
  ({
    id,
    nombre: "QA",
    apellido_paterno: "PRUEBA",
    activo: true,
    puesto: 1,
    puesto_nombre: "DESARROLLADOR",
    departamento: 1,
    departamento_nombre: "GENERAL",
    sucursal: 1,
    sucursal_nombre: "Toneles",
    ...overrides,
  }) as Employee;

test.describe("getStaleEmployeeDialogNotice", () => {
  test("desactivar: si `activo` pasa a false con el diálogo abierto y sin acción propia, se cierra con aviso", () => {
    expect(
      getStaleEmployeeDialogNotice({ targetId: 18, target: { activo: false }, expectedActivo: true, isBusy: false }),
    ).toEqual({
      key: "employee-stale-18-false",
      message: "El empleado cambió de estatus: ya está inactivo. Se actualizó el listado.",
    });
  });

  test("reactivar: si `activo` pasa a true por fuera, se cierra con aviso", () => {
    expect(
      getStaleEmployeeDialogNotice({ targetId: 18, target: { activo: true }, expectedActivo: false, isBusy: false })
        ?.message,
    ).toBe("El empleado cambió de estatus: ya está activo. Se actualizó el listado.");
  });

  test("el empleado ya no está en el listado: aviso de registro inexistente", () => {
    expect(
      getStaleEmployeeDialogNotice({ targetId: 18, target: null, expectedActivo: true, isBusy: false }),
    ).toEqual({ key: "employee-stale-18-gone", message: "El empleado ya no existe. Se actualizó el listado." });
  });

  test("la acción PROPIA en vuelo no cierra el diálogo aunque el optimista ya invirtió `activo`", () => {
    expect(
      getStaleEmployeeDialogNotice({ targetId: 18, target: { activo: false }, expectedActivo: true, isBusy: true }),
    ).toBeNull();
    expect(
      getStaleEmployeeDialogNotice({ targetId: 18, target: null, expectedActivo: true, isBusy: true }),
    ).toBeNull();
  });

  test("sin cambios, o sin diálogo abierto, no hay aviso", () => {
    expect(
      getStaleEmployeeDialogNotice({ targetId: 18, target: { activo: true }, expectedActivo: true, isBusy: false }),
    ).toBeNull();
    expect(
      getStaleEmployeeDialogNotice({ targetId: null, target: null, expectedActivo: true, isBusy: false }),
    ).toBeNull();
  });
});

test.describe("empleados › nombres de los FK de la respuesta", () => {
  const rows = [
    employee(1, {
      puesto: 99,
      puesto_nombre: "ALMACENISTA",
      departamento: 7,
      departamento_nombre: "LOGÍSTICA",
      sucursal: 61,
      sucursal_nombre: "Norte",
    }),
    employee(2),
  ];

  test("la celda y la opción del filtro de encabezado muestran el mismo texto", () => {
    const columns = getColumns({ canEdit: false, canDelete: false });
    for (const id of ["puesto", "departamento", "sucursal"] as const) {
      const column = columns.find((c) => c.id === id) as { accessorFn: (row: unknown, index: number) => unknown };
      const spec = EMPLOYEE_HEADER_FILTERS[id];
      if (spec?.type !== "distinct") throw new Error(`${id}: se esperaba un spec distinct`);
      const options = buildDistinctFilterOptions(rows, spec.get, spec.label);
      const cellText = column.accessorFn(rows[0], 0);
      const option = options.find((o) => o.value === String(spec.get(rows[0])));
      expect(option?.label).toBe(cellText);
    }
  });
});
