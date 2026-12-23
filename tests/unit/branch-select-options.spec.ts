import { expect, test } from "@playwright/test";
import { branchSelectOptions } from "@/src/features/branches/utils/branchSelectOptions";

/** La sucursal vigente siempre tiene opción en el select (EC-1160 almacenes, EC-1170 series). */

const BRANCHES = [
  { id: 1, codigo: "S1", nombre: "Uno" },
  { id: 2, codigo: "S2", nombre: "Dos" },
];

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
