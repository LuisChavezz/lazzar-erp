import { expect, test } from "@playwright/test";
import { materialNameWithColor, materialVariantKey } from "@/src/utils/materialVariant";

/** EC-1151: un material es el producto más su color (nucleo-erp#1930). */
test.describe("materialNameWithColor", () => {
  test("con color, el formato del backend", () => {
    expect(materialNameWithColor("SHIFON", "NEGRO")).toBe("SHIFON - NEGRO");
  });

  test("sin color, el nombre tal cual", () => {
    for (const color of [null, undefined, "", "  "]) {
      expect(materialNameWithColor("SHIFON", color)).toBe("SHIFON");
    }
  });

  test("no adivina si el nombre ya menciona el color: se llama solo con el color aparte", () => {
    expect(materialNameWithColor("HILO NEGRO", "NEGRO")).toBe("HILO NEGRO - NEGRO");
  });
});

test("materialVariantKey distingue cada color y la fila sin color", () => {
  const keys = [
    materialVariantKey(55, 901),
    materialVariantKey(55, 902),
    materialVariantKey(55, null),
    materialVariantKey(56, null),
  ];
  expect(new Set(keys).size).toBe(4);
  // Un campo ausente equivale a "sin color".
  expect(materialVariantKey(55, undefined)).toBe(materialVariantKey(55, null));
  // Sin separador, 5 + 5901 y 55 + 901 chocarían.
  expect(materialVariantKey(5, 5901)).not.toBe(materialVariantKey(55, 901));
});
