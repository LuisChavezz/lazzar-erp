import { expect, test } from "@playwright/test";
import { SerieFolioFormSchema } from "@/src/features/series-folios/schemas/serie-folio.schema";
import { isFolioRangeValid, parseFolioInput } from "@/src/features/series-folios/utils/folioRange";
import { upperCaseKeepingAnio } from "@/src/features/series-folios/utils/upperCaseKeepingAnio";

/** EC-1170: reglas puras del formulario de series. */

test("parseFolioInput distingue vacío de 0", () => {
  expect(["", "0", "12"].map(parseFolioInput)).toEqual([null, 0, 12]);
});

test("isFolioRangeValid usa el inicial que aplica el backend y solo compara con folio final", () => {
  expect(isFolioRangeValid(500, null)).toBe(true);
  expect(isFolioRangeValid(null, 1)).toBe(true);
  expect(isFolioRangeValid(0, 1)).toBe(true);
  expect(isFolioRangeValid(5, 5)).toBe(true);
  expect(isFolioRangeValid(5, 4)).toBe(false);
});

test("upperCaseKeepingAnio solo respeta el marcador completo", () => {
  expect(upperCaseKeepingAnio("op-{Anio}-{ANIO}-anio")).toBe("OP-{anio}-{anio}-ANIO");
  expect(upperCaseKeepingAnio("{anio")).toBe("{ANIO");
});

test("los largos máximos se miden ya recortados", () => {
  const { prefijo, sufijo, separador } = SerieFolioFormSchema.shape;
  for (const schema of [prefijo, sufijo]) {
    expect(schema.safeParse(` ${"A".repeat(20)} `).success).toBe(true);
    expect(schema.safeParse("A".repeat(21)).success).toBe(false);
  }
  expect(separador.safeParse(" ----- ").success).toBe(true);
  expect(separador.safeParse("------").success).toBe(false);
});
