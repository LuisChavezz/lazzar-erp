import { expect, test } from "@playwright/test";
import { diffWarehouseValues, warehouseEditValues } from "@/src/features/warehouses/utils/warehouseFormValues";
import type { Warehouse } from "@/src/features/warehouses/interfaces/warehouse.interface";

/** EC-1160: la sucursal que se ve en el formulario de almacenes es la que se guarda. */

const VALUES = { sucursal: 1, codigo: "ALM-10", nombre: "TELAS" };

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
