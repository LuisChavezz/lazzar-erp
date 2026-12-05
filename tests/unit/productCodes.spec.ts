import { expect, test } from "@playwright/test";
import {
  productCodesText,
  productCodesTitle,
  productDisplayCodes,
  productLabel,
} from "@/src/utils/productCodes";

test.describe("Códigos visibles de un producto (EC-1056)", () => {
  test("muestra codigo y cod_proscai cuando existen y son distintos", () => {
    expect(productDisplayCodes("10001", "B00066")).toEqual({ codigo: "10001", codProscai: "B00066" });
    expect(productCodesText("10001", "B00066")).toBe("10001 · B00066");
    expect(productCodesTitle("10001", "B00066")).toBe("Código 10001 · Código Proscai B00066");
    expect(productLabel("Playera", "10001", "B00066")).toBe("Playera (10001 · B00066)");
  });

  test("un solo código cuando los dos son el mismo, sin espacios ni mayúsculas", () => {
    expect(productDisplayCodes("b00066 ", " B00066")).toEqual({ codigo: "b00066", codProscai: "" });
    expect(productLabel("Playera", "B00066", "b00066")).toBe("Playera (B00066)");
  });

  test("el que exista cuando falta el otro", () => {
    // Catálogo oficial: `codigo` nulo.
    expect(productLabel("Playera", null, "A00007")).toBe("Playera (A00007)");
    expect(productCodesTitle(null, "A00007")).toBe("Código Proscai A00007");
    // Desarrollo sin Proscai.
    expect(productLabel("Playera", "10001", "")).toBe("Playera (10001)");
    expect(productCodesTitle("10001", undefined)).toBe("Código 10001");
  });

  test("solo el nombre sin códigos; los espacios no cuentan como código", () => {
    expect(productLabel("Playera", null, "")).toBe("Playera");
    expect(productLabel("Playera", "  ", "   ")).toBe("Playera");
    expect(productCodesText(undefined, null)).toBe("");
    expect(productCodesTitle(undefined, null)).toBe("");
  });
});
