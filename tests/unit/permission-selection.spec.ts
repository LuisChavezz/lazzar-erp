import { expect, test } from "@playwright/test";
import {
  countPermissionSelection,
  permissionSelectionLabel,
} from "@/src/features/roles/utils/permissionSelection";

const ids = (...values: number[]) => values.map((id) => ({ id }));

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
