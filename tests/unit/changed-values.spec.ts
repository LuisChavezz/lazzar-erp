import { expect, test } from "@playwright/test";
import { changedValues } from "@/src/utils/changedValues";

test("solo lo que cambió respecto a como se abrió", () => {
  const original = { nombre: "A", unidad: 0, activo: true };
  expect(changedValues(original, { ...original })).toEqual({});
  expect(changedValues(original, { nombre: "A", unidad: 2, activo: false })).toEqual({ unidad: 2, activo: false });
});

test("un valor vaciado también es un cambio", () => {
  expect(changedValues({ nombre: "A" }, { nombre: "" })).toEqual({ nombre: "" });
});
