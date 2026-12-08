import { expect, test } from "@playwright/test";
import { decideLateFieldDefault } from "@/src/utils/lateFieldDefault";
import { almacenUnicoDeSucursal } from "@/src/features/purchase-orders/utils/purchaseOrderDelivery";
import { pickBranchWarehouseId } from "@/src/features/reports/utils/pickBranchWarehouseId";
import {
  LAST_WAREHOUSE_STORAGE_KEY,
  readLastWarehouse,
  rememberLastWarehouse,
  resolveWarehouseDefault,
} from "@/src/features/warehouses/utils/lastWarehouseStorage";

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

test.describe("último almacén usado (por usuario, empresa, sucursal y pantalla)", () => {
  type Globals = { window?: unknown };
  const globals = globalThis as unknown as Globals;
  type Mode = "ok" | "blocked" | "quota";

  /** Instala un `window.localStorage` falso mientras corre `run`. */
  const withStorage = <T>(data: Map<string, string>, run: () => T, mode: Mode = "ok"): T => {
    const previous = globals.window;
    const fail = () => {
      throw new DOMException("bloqueado", "SecurityError");
    };
    const storage = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: mode === "ok" ? (key: string, value: string) => void data.set(key, value) : fail,
      removeItem: (key: string) => void data.delete(key),
    };
    globals.window =
      mode === "blocked"
        ? Object.defineProperty({}, "localStorage", { get: fail })
        : { localStorage: storage };
    const originalWarn = console.warn;
    console.warn = () => {};
    try {
      return run();
    } finally {
      console.warn = originalWarn;
      globals.window = previous;
    }
  };

  const scope = {
    userId: "4",
    companyId: 1,
    branchId: 10,
    screen: "purchase-order",
  } as const;
  /** Activos de la sucursal 10 y el respaldo (ninguno: tiene varios). */
  const activosSucursal = [1, 2, 3];

  test("se aplica el recordado si sigue activo en la sucursal", () => {
    const data = new Map<string, string>();
    withStorage(data, () => {
      rememberLastWarehouse(scope, 2);
      const remembered = readLastWarehouse(scope);
      expect(remembered).toBe(2);
      expect(resolveWarehouseDefault(remembered, activosSucursal, null)).toBe(2);
    });
  });

  test("un recordado que ya no es válido cae al respaldo (único de la sucursal) o a nada", () => {
    expect(resolveWarehouseDefault(9, activosSucursal, null)).toBeNull();
    expect(resolveWarehouseDefault(9, [5], 5)).toBe(5);
    expect(resolveWarehouseDefault(null, [5], 5)).toBe(5);
  });

  test("cada pantalla, sucursal y empresa recuerda el suyo", () => {
    const data = new Map<string, string>();
    withStorage(data, () => {
      rememberLastWarehouse(scope, 2);
      rememberLastWarehouse({ ...scope, screen: "stock-transfer" }, 3);
      expect(readLastWarehouse(scope)).toBe(2);
      expect(readLastWarehouse({ ...scope, screen: "stock-transfer" })).toBe(3);
      expect(readLastWarehouse({ ...scope, screen: "location" })).toBeNull();
      expect(readLastWarehouse({ ...scope, branchId: 11 })).toBeNull();
      expect(readLastWarehouse({ ...scope, companyId: 2 })).toBeNull();
    });
  });

  test("otro usuario no lo reutiliza, y al guardar el suyo se descarta lo ajeno", () => {
    const data = new Map<string, string>();
    withStorage(data, () => {
      rememberLastWarehouse(scope, 2);
      expect(readLastWarehouse({ ...scope, userId: "5" })).toBeNull();
      rememberLastWarehouse({ ...scope, userId: "5", screen: "location" }, 3);
      expect(readLastWarehouse(scope)).toBeNull();
      expect(JSON.parse(data.get(LAST_WAREHOUSE_STORAGE_KEY)!)).toEqual({
        userId: "5",
        entries: { "1:10:location": 3 },
      });
    });
  });

  test("almacenamiento bloqueado, lleno o corrupto: no lanza y no recuerda nada", () => {
    expect(
      withStorage(new Map(), () => {
        rememberLastWarehouse(scope, 2);
        return readLastWarehouse(scope);
      }, "blocked"),
    ).toBeNull();
    const full = new Map<string, string>();
    expect(
      withStorage(full, () => {
        rememberLastWarehouse(scope, 2);
        return readLastWarehouse(scope);
      }, "quota"),
    ).toBeNull();
    const corrupt = new Map([[LAST_WAREHOUSE_STORAGE_KEY, "{no es json"]]);
    expect(withStorage(corrupt, () => readLastWarehouse(scope))).toBeNull();
    const wrongShape = new Map([[LAST_WAREHOUSE_STORAGE_KEY, '{"userId":"4","entries":{"1:10:purchase-order":"x"}}']]);
    expect(withStorage(wrongShape, () => readLastWarehouse(scope))).toBeNull();
    // Sin recordado, el respaldo sigue funcionando.
    expect(resolveWarehouseDefault(null, [5], 5)).toBe(5);
  });

  test("sin window (servidor) no lee ni escribe", () => {
    rememberLastWarehouse(scope, 2);
    expect(readLastWarehouse(scope)).toBeNull();
  });

  test("edición: el formulario no pide valor por defecto (null), lo recordado no se aplica", () => {
    expect(decideLateFieldDefault({ defaultValue: null, appliedFor: null, current: 7, empty: 0 })).toEqual({
      apply: false,
      appliedFor: null,
    });
  });
});
