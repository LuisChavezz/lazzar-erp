import { expect, test } from "@playwright/test";
import type { ColumnDef } from "@tanstack/react-table";
import { employeeHeaderFilter, withHeaderFilters } from "@/src/components/withHeaderFilters";

/**
 * El filtro de empleado compartido por las páginas de RH: con el
 * `empleado_activo` de la respuesta (EC-1036), marca " (inactivo)" en la
 * opción de un dado de baja (un homónimo activo queda distinguible), pero
 * sigue filtrando por el id.
 */

type Row = { id: number; empleado: number; empleado_nombre: string; empleado_activo?: boolean };

const rows: Row[] = [
  { id: 1, empleado: 1, empleado_nombre: "ANA PÉREZ", empleado_activo: true },
  { id: 2, empleado: 2, empleado_nombre: "ANA PÉREZ", empleado_activo: false },
  { id: 3, empleado: 3, empleado_nombre: "LUIS GÓMEZ", empleado_activo: true },
];

const column = (data: Row[]) =>
  withHeaderFilters([{ id: "empleado", header: "Empleado" }] as ColumnDef<Row, unknown>[], data, {
    empleado: employeeHeaderFilter<Row>(),
  })[0];

type FilterFn = (row: { original: Row }, columnId: string, filterValue: unknown) => boolean;

test.describe("employeeHeaderFilter", () => {
  test("el inactivo lleva \" (inactivo)\" y se distingue del homónimo activo", () => {
    const options = column(rows).meta?.headerFilter?.options ?? [];
    expect(options.map((o) => [o.value, o.label])).toEqual([
      [undefined, "Todos"],
      ["1", "ANA PÉREZ"],
      ["2", "ANA PÉREZ (inactivo)"],
      ["3", "LUIS GÓMEZ"],
    ]);
  });

  test("sin `empleado_activo` (contratos, incidencias), los nombres van tal cual", () => {
    const plain: Row[] = rows.map((row) => ({ id: row.id, empleado: row.empleado, empleado_nombre: row.empleado_nombre }));
    expect(column(plain).meta?.headerFilter?.options.map((o) => o.label)).toEqual([
      "Todos",
      "ANA PÉREZ",
      "ANA PÉREZ",
      "LUIS GÓMEZ",
    ]);
  });

  test("sigue filtrando por el id", () => {
    const filterFn = column(rows).filterFn as unknown as FilterFn;
    expect(rows.filter((original) => filterFn({ original }, "empleado", "2")).map((r) => r.id)).toEqual([2]);
  });
});
