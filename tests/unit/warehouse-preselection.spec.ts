import { expect, test } from "@playwright/test";
import { decideLateFieldDefault } from "@/src/utils/lateFieldDefault";
import { almacenUnicoDeSucursal } from "@/src/features/purchase-orders/utils/purchaseOrderDelivery";
import { pickBranchWarehouseId } from "@/src/features/reports/utils/pickBranchWarehouseId";

/**
 * EC-1069: almacén preseleccionado en traspaso (origen), movimiento de
 * inventario, ubicación, Existencias (WMS) y orden de compra. Siempre editable:
 * solo con el campo vacío, nunca al editar y nunca sobre una elección.
 */

/** Simula los efectos sucesivos de `useLateFieldDefault` sobre un campo. */
const run = (steps: { defaultValue: number | null; current?: number }[], initial = 0) => {
  let appliedFor: number | null = null;
  let value = initial;
  const applied: number[] = [];
  for (const step of steps) {
    if (step.current !== undefined) value = step.current;
    const next: { apply: boolean; appliedFor: number | null } = decideLateFieldDefault({ defaultValue: step.defaultValue, appliedFor, current: value, empty: 0 });
    appliedFor = next.appliedFor;
    if (next.apply && step.defaultValue !== null) {
      value = step.defaultValue;
      applied.push(step.defaultValue);
    }
  }
  return { value, applied };
};

test.describe("decideLateFieldDefault", () => {
  test("registro nuevo: el valor llega tarde y se coloca con el campo vacío", () => {
    expect(run([{ defaultValue: null }, { defaultValue: 7 }])).toEqual({ value: 7, applied: [7] });
  });

  test("edición (defaultValue null siempre): conserva el valor cargado", () => {
    expect(run([{ defaultValue: null }, { defaultValue: null }], 3)).toEqual({ value: 3, applied: [] });
  });

  test("con un valor ya puesto (cargado o elegido) no lo pisa", () => {
    expect(run([{ defaultValue: 7 }], 3)).toEqual({ value: 3, applied: [] });
  });

  test("el usuario elige otro y después el default se re-renderiza igual: no lo pisa", () => {
    expect(run([{ defaultValue: 7 }, { defaultValue: 7, current: 9 }, { defaultValue: 7 }])).toEqual({
      value: 9,
      applied: [7],
    });
  });

  test("si el usuario lo vacía a propósito, el mismo valor no se le impone otra vez", () => {
    expect(run([{ defaultValue: 7 }, { defaultValue: 7, current: 0 }])).toEqual({ value: 0, applied: [7] });
  });

  test("un valor por defecto nuevo con el campo vacío se aplica (cambio de sucursal)", () => {
    expect(run([{ defaultValue: 7 }, { defaultValue: 8, current: 0 }])).toEqual({ value: 8, applied: [7, 8] });
  });

  test("tras un tramo sin valor, volver al mismo default lo decide de nuevo", () => {
    expect(
      run([{ defaultValue: 7 }, { defaultValue: null, current: 0 }, { defaultValue: 7 }]),
    ).toEqual({ value: 7, applied: [7, 7] });
  });
});

test.describe("almacén de la sucursal", () => {
  const warehouses = [
    { id_almacen: 1, sucursal: 10, estatus: "ACTIVO" },
    { id_almacen: 2, sucursal: 20, estatus: "ACTIVO" },
    { id_almacen: 3, sucursal: 20, estatus: "ACTIVO" },
    { id_almacen: 4, sucursal: 30, estatus: "INACTIVO" },
  ] as const;

  test("traspaso, movimiento, ubicación y Existencias: el único activo de la sucursal", () => {
    expect(pickBranchWarehouseId(10, warehouses)).toBe(1);
    expect(pickBranchWarehouseId(20, warehouses)).toBeNull();
    expect(pickBranchWarehouseId(30, warehouses)).toBeNull();
    expect(pickBranchWarehouseId(null, warehouses)).toBeNull();
  });

  test("orden de compra: el único de la sucursal ELEGIDA, del mismo conjunto que el select", () => {
    const almacenes = [
      { id_almacen: 1, sucursal_id: 10 },
      { id_almacen: 2, sucursal_id: 20 },
      { id_almacen: 3, sucursal_id: 20 },
      { id_almacen: 5, sucursal_id: null },
    ];
    expect(almacenUnicoDeSucursal(almacenes, 10)).toBe(1);
    expect(almacenUnicoDeSucursal(almacenes, 20)).toBeNull();
    expect(almacenUnicoDeSucursal(almacenes, 0)).toBeNull();
    expect(almacenUnicoDeSucursal(almacenes, 99)).toBeNull();
  });
});
