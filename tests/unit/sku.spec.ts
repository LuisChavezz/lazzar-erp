import { expect, test } from "@playwright/test";
import { formatSku, hasLineCode, isProscaiCodeRedundant, splitSku } from "@/src/utils/sku";

test.describe("Proscai redundante con el SKU (EC-1054)", () => {
  test("es redundante cuando el SKU empieza con el código Proscai", () => {
    expect(isProscaiCodeRedundant("B00066ARE2XC", "B00066")).toBe(true);
    expect(isProscaiCodeRedundant("B00066M/R2XC", "B00066")).toBe(true);
  });

  test("no lo es si el código es otro", () => {
    expect(isProscaiCodeRedundant("B00066ARE2XC", "B00067")).toBe(false);
    expect(isProscaiCodeRedundant("1000503CH", "0077")).toBe(false);
  });

  test("un código vacío o con espacios nunca es redundante", () => {
    expect(isProscaiCodeRedundant("B00066ARE2XC", "")).toBe(false);
    expect(isProscaiCodeRedundant("B00066ARE2XC", "   ")).toBe(false);
    expect(isProscaiCodeRedundant("B00066ARE2XC", null)).toBe(false);
    expect(isProscaiCodeRedundant("B00066ARE2XC", undefined)).toBe(false);
  });

  test("sin SKU se conserva: puede ser el único identificador", () => {
    expect(isProscaiCodeRedundant(null, "B00066")).toBe(false);
    expect(isProscaiCodeRedundant(undefined, "B00066")).toBe(false);
    expect(isProscaiCodeRedundant("  ", "B00066")).toBe(false);
  });

  test("ignora mayúsculas y espacios alrededor", () => {
    expect(isProscaiCodeRedundant(" b00066are2xc ", "B00066")).toBe(true);
    expect(isProscaiCodeRedundant("B00066ARE2XC", " b00066 ")).toBe(true);
  });
});

test.describe("SKU estilo Inditex", () => {
  test("separa modelo (4), color (3) y talla", () => {
    expect(splitSku("1000503CH")).toEqual({ modelo: "1000", color: "503", talla: "CH" });
    expect(splitSku("1000503G")).toEqual({ modelo: "1000", color: "503", talla: "G" });
    expect(splitSku("1000503xl")?.talla).toBe("XL");
    expect(formatSku("1000503CH")).toBe("1000 / 503 / CH");
  });

  test("lo que no sigue el formato se muestra tal cual", () => {
    expect(splitSku("36V9")).toBeNull();
    expect(splitSku("1A330-BLA")).toBeNull();
    expect(formatSku("1A330-BLA")).toBe("1A330-BLA");
    expect(formatSku(null)).toBe("");
  });

  test("hay columna si algún renglón trae SKU o código del producto", () => {
    expect(hasLineCode([{ producto_variante_sku: null, producto_codigo: "36V9" }])).toBe(true);
    expect(hasLineCode([{ producto_variante_sku: "1000503CH" }])).toBe(true);
    expect(hasLineCode([{ producto_variante_sku: null, producto_codigo: " " }])).toBe(false);
  });
});
