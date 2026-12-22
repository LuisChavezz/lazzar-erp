import { expect, test } from "@playwright/test";
import { resolveCatalogFieldValue } from "@/src/utils/catalogFieldValue";

const resolve = (current: number, cleared: number | null, availableIds: number[] | null) =>
  resolveCatalogFieldValue({ current, cleared, availableIds });

test("sin catálogo cargado no decide nada", () => {
  expect(resolve(5, null, null)).toEqual({ value: 5, cleared: null });
});

test("un valor que está en el catálogo se queda", () => {
  expect(resolve(5, null, [4, 5])).toEqual({ value: 5, cleared: null });
});

test("un valor que no está se vacía, y vuelve si el catálogo lo vuelve a traer", () => {
  expect(resolve(5, null, [4])).toEqual({ value: 0, cleared: 5 });
  expect(resolve(0, 5, [4])).toEqual({ value: 0, cleared: 5 });
  expect(resolve(0, 5, [4, 5])).toEqual({ value: 5, cleared: null });
});

test("lo que el usuario eligió después no se pisa", () => {
  expect(resolve(4, 5, [4, 5])).toEqual({ value: 4, cleared: null });
});

test("un campo que ya estaba vacío sigue vacío", () => {
  expect(resolve(0, null, [4, 5])).toEqual({ value: 0, cleared: null });
});
