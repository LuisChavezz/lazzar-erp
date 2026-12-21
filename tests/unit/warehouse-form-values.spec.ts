import { expect, test } from "@playwright/test";
import {
  branchSelectOptions,
  diffWarehouseValues,
  warehouseEditValues,
} from "@/src/features/warehouses/utils/warehouseFormValues";
import type { Warehouse } from "@/src/features/warehouses/interfaces/warehouse.interface";

/** EC-1160: la sucursal que se ve en el formulario de almacenes es la que se guarda. */

const BRANCHES = [
  { id: 1, codigo: "S1", nombre: "Uno" },
  { id: 2, codigo: "S2", nombre: "Dos" },
];
const VALUES = { sucursal: 1, codigo: "ALM-10", nombre: "TELAS" };

test.describe("branchSelectOptions", () => {
  test("con la vigente en la lista, solo la lista", () => {
    expect(branchSelectOptions(BRANCHES, true, [1, 1])).toEqual([
      { value: 1, label: "S1 - Uno" },
      { value: 2, label: "S2 - Dos" },
    ]);
  });

  test("lista cargada sin ella: se agrega como no disponible", () => {
    expect(branchSelectOptions(BRANCHES, true, [7, 7]).at(-1)).toEqual({
      value: 7,
      label: "Sucursal #7 (no disponible)",
    });
  });

  test("sin lista cargada se identifica, pero no se afirma que falte", () => {
    expect(branchSelectOptions([], false, [7])).toEqual([{ value: 7, label: "Sucursal #7" }]);
  });

  test("la original sigue entre las opciones tras elegir otra", () => {
    expect(branchSelectOptions(BRANCHES, true, [7, 2]).map((option) => option.value)).toEqual([1, 2, 7]);
  });

  test("sin sucursal elegida no agrega ninguna", () => {
    expect(branchSelectOptions([], true, [0, 0])).toEqual([]);
  });
});

test.describe("diffWarehouseValues", () => {
  test("solo lo que cambió", () => {
    expect(diffWarehouseValues(VALUES, { ...VALUES, nombre: "AVIOS" })).toEqual({ nombre: "AVIOS" });
    expect(diffWarehouseValues(VALUES, { ...VALUES, sucursal: 2 })).toEqual({ sucursal: 2 });
    expect(diffWarehouseValues(VALUES, { ...VALUES, codigo: "X" })).toEqual({ codigo: "X" });
  });

  test("sin cambios, vacío", () => {
    expect(diffWarehouseValues(VALUES, { ...VALUES })).toEqual({});
  });
});

test("warehouseEditValues toma los valores del almacén; sin sucursal, ninguna elegida", () => {
  const warehouse = { id_almacen: 10, empresa: 1, ...VALUES } as Warehouse;
  expect(warehouseEditValues(warehouse)).toEqual(VALUES);
  expect(warehouseEditValues({ ...warehouse, sucursal: null as unknown as number }).sucursal).toBe(0);
});
