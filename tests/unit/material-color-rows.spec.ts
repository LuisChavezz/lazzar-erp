import { expect, test } from "@playwright/test";
import {
  colorMixWarning,
  COLOR_PENDING,
  duplicateColorIndexes,
  insertMaterialRow,
  isLastMaterialRow,
  keepMaterialRows,
  type SavedMaterialRow,
  takenColors,
  withColorOnlyIfChosen,
} from "@/src/features/bom/utils/materialColorRows";

/** EC-1153: renglones de material identificados por material + color. */

const row = (componente: number, componente_variante: number | null, cantidad = "1") => ({
  componente,
  componente_variante,
  cantidad,
});

const saved = (componente: number, variante: number | null, color: string | null, activo = true): SavedMaterialRow => ({
  componente,
  componente_variante: variante,
  componente_variante_color: color,
  activo,
});

test("el mismo material + color repetido se marca en el renglón que lo repite", () => {
  expect(duplicateColorIndexes([row(1, 901), row(2, 901), row(1, 902), row(1, 901)])).toEqual([3]);
  expect(duplicateColorIndexes([row(1, null), row(1, 901), row(1, null)])).toEqual([2]);
  expect(duplicateColorIndexes([row(1, COLOR_PENDING), row(1, COLOR_PENDING)])).toEqual([]);
});

test("los colores ocupados son los de los demás renglones del mismo material", () => {
  const rows = [row(1, 901), row(1, null), row(1, COLOR_PENDING), row(2, 950)];
  expect([...takenColors(rows, 0)]).toEqual([null]);
  expect([...takenColors(rows, 2)]).toEqual([901, null]);
  expect([...takenColors(rows, 3)]).toEqual([]);
});

test("otro color entra junto a su material, no al final", () => {
  const rows = insertMaterialRow([row(1, 901), row(2, null)], row(1, COLOR_PENDING));
  expect(rows.map((r) => [r.componente, r.componente_variante])).toEqual([[1, 901], [1, 0], [2, null]]);
  expect(rows.map((_, index) => isLastMaterialRow(rows, index))).toEqual([false, true, true]);
});

test("volver del Paso 1 conserva cada color con lo capturado", () => {
  const current = [row(1, 901, "2"), row(1, 902, "3"), row(2, null, "4")];
  expect(keepMaterialRows(current, [3, 1], (componente) => row(componente, null))).toEqual([
    row(3, null),
    row(1, 901, "2"),
    row(1, 902, "3"),
  ]);
});

test("componente_variante solo viaja en los renglones con color", () => {
  expect(withColorOnlyIfChosen(row(1, null))).toEqual({ componente: 1, cantidad: "1" });
  expect(withColorOnlyIfChosen(row(1, 901))).toEqual({ componente: 1, cantidad: "1", componente_variante: 901 });
});

test.describe("aviso de mezcla con y sin color", () => {
  test("en el propio asistente", () => {
    expect(colorMixWarning([row(1, null), row(1, 901)], 1, "SHIFON")).toBe(
      "SHIFON va con color y sin color: la OP consumirá los dos renglones.",
    );
    expect(colorMixWarning([row(1, 902), row(1, 901)], 1, "SHIFON")).toBeNull();
    expect(colorMixWarning([row(1, null), row(2, 901)], 1, "SHIFON")).toBeNull();
    // Un renglón al que aún le falta su color no cuenta.
    expect(colorMixWarning([row(1, null), row(1, COLOR_PENDING)], 1, "SHIFON")).toBeNull();
  });

  test("contra la lista ya guardada, solo con renglones activos", () => {
    expect(colorMixWarning([row(1, 901)], 1, "SHIFON", [saved(1, null, null)])).toBe(
      "La lista de materiales guardada ya tiene SHIFON sin color: la OP consumirá los dos renglones.",
    );
    expect(colorMixWarning([row(1, null)], 1, "SHIFON", [saved(1, 901, "NEGRO")])).toBe(
      "La lista de materiales guardada ya tiene SHIFON - NEGRO: la OP consumirá los dos renglones.",
    );
    expect(colorMixWarning([row(1, 902)], 1, "SHIFON", [saved(1, 901, "NEGRO")])).toBeNull();
    expect(colorMixWarning([row(1, 901)], 1, "SHIFON", [saved(1, null, null, false)])).toBeNull();
  });
});
