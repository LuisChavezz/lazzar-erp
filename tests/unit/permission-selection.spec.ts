import { expect, test } from "@playwright/test";
import {
  applyPermissionChanges,
  countPermissionSelection,
  permissionSelectionLabel,
  withPermissionChange,
  type PermissionChanges,
} from "@/src/features/roles/utils/permissionSelection";

const ids = (...values: number[]) => values.map((id) => ({ id }));

test.describe("applyPermissionChanges", () => {
  const changes: PermissionChanges = new Map([[4, true], [2, false]]);

  test("sin cambios es la lista cargada, también vacía", () => {
    expect(applyPermissionChanges([1, 2], new Map())).toEqual([1, 2]);
    expect(applyPermissionChanges([], new Map())).toEqual([]);
  });

  test("aplica lo marcado y lo desmarcado sobre una lista nueva", () => {
    expect(applyPermissionChanges([1, 2], changes)).toEqual([1, 4]);
    expect(applyPermissionChanges([1, 2, 3], changes)).toEqual([1, 3, 4]);
  });

  test("un id que la lista ya trae como se quería no se invierte ni se repite", () => {
    expect(applyPermissionChanges([1, 3, 4], changes)).toEqual([1, 3, 4]);
  });

  test("conserva los ids que no están en el catálogo y no muta la lista", () => {
    const assigned = [99, 2];
    expect(applyPermissionChanges(assigned, changes)).toEqual([99, 4]);
    expect(assigned).toEqual([99, 2]);
  });
});

test.describe("withPermissionChange", () => {
  test("anota el estado deseado sin mutar los cambios anteriores", () => {
    const before: PermissionChanges = new Map();
    expect([...withPermissionChange(before, [1, 2], 4, true)]).toEqual([[4, true]]);
    expect([...withPermissionChange(before, [1, 2], 2, false)]).toEqual([[2, false]]);
    expect(before.size).toBe(0);
  });

  test("volver al estado de la lista deja de ser un cambio", () => {
    const checked = withPermissionChange(new Map(), [1, 2], 4, true);
    const reverted = withPermissionChange(checked, [1, 2], 4, false);
    expect(reverted.size).toBe(0);
    // Si otra persona agrega después el 4, se conserva.
    expect(applyPermissionChanges([1, 2, 4], reverted)).toEqual([1, 2, 4]);
  });

  test("desmarcar algo que marcó y que la lista nueva ya trae sí es un cambio", () => {
    const checked = withPermissionChange(new Map(), [1, 2], 4, true);
    const unchecked = withPermissionChange(checked, [1, 2, 4], 4, false);
    expect(applyPermissionChanges([1, 2, 4], unchecked)).toEqual([1, 2]);
  });
});

test.describe("countPermissionSelection", () => {
  const catalog = ids(1, 2, 3, 4);

  test("sin búsqueda no hay nada oculto", () => {
    expect(countPermissionSelection([1, 3], catalog, catalog)).toEqual({ total: 2, hiddenBySearch: 0 });
  });

  test("cuenta los marcados que la búsqueda no muestra", () => {
    expect(countPermissionSelection([1, 2, 3], catalog, ids(3, 4))).toEqual({
      total: 3,
      hiddenBySearch: 2,
    });
  });

  test("una búsqueda sin resultados oculta todos los marcados", () => {
    expect(countPermissionSelection([1, 2], catalog, [])).toEqual({ total: 2, hiddenBySearch: 2 });
  });

  test("un id fuera del catálogo suma al total y nunca a la búsqueda", () => {
    expect(countPermissionSelection([1, 99], catalog, catalog)).toEqual({ total: 2, hiddenBySearch: 0 });
    expect(countPermissionSelection([1, 99], catalog, ids(3, 4))).toEqual({ total: 2, hiddenBySearch: 1 });
  });

  test("sin nada marcado", () => {
    expect(countPermissionSelection([], catalog, [])).toEqual({ total: 0, hiddenBySearch: 0 });
  });
});

test("permissionSelectionLabel: singular, plural, ninguno y fuera de la búsqueda", () => {
  const label = (total: number, hiddenBySearch: number) =>
    permissionSelectionLabel({ total, hiddenBySearch });
  expect(label(0, 0)).toBe("Ningún permiso seleccionado");
  expect(label(1, 0)).toBe("1 permiso seleccionado");
  expect(label(12, 0)).toBe("12 permisos seleccionados");
  expect(label(1, 1)).toBe("1 permiso seleccionado, 1 fuera de la búsqueda");
  expect(label(12, 9)).toBe("12 permisos seleccionados, 9 fuera de la búsqueda");
});
