import { expect, test } from "@playwright/test";
import { colorNoRepetido, describeVariant } from "@/src/utils/variantLabel";

test.describe("describeVariant", () => {
  test("nombre · color · talla con solo las partes conocidas", () => {
    expect(describeVariant({ nombre: "Playera", color: "Azul", talla: "CH" })).toBe("Playera · Azul · CH");
    expect(describeVariant({ nombre: "Playera", color: null, talla: "M" })).toBe("Playera · M");
    expect(describeVariant({ nombre: "Playera", color: "Azul" })).toBe("Playera · Azul");
    expect(describeVariant({ nombre: "Gorra" })).toBe("Gorra");
    expect(describeVariant({ nombre: null, color: "  ", talla: "" })).toBe("");
  });

  test("no repite el color que el nombre ya trae como palabra completa", () => {
    expect(describeVariant({ nombre: "BATA EJECUTIVA DAMA BLANCO", color: "Blanco", talla: "M" })).toBe(
      "BATA EJECUTIVA DAMA BLANCO · M",
    );
    expect(describeVariant({ nombre: "Playera Rojos", color: "Rojo", talla: "CH" })).toBe(
      "Playera Rojos · Rojo · CH",
    );
  });

  test("colorNoRepetido: el chip de la factura no repite el color del nombre", () => {
    // Paso 2 de la factura: nombre + chip "Color · Talla".
    expect(colorNoRepetido("BATA EJECUTIVA DAMA BLANCO", "Blanco")).toBeNull();
    expect(colorNoRepetido("Playera", " Azul ")).toBe("Azul");
    expect(colorNoRepetido("Playera Rojos", "Rojo")).toBe("Rojo");
    expect(colorNoRepetido("Playera", null)).toBeNull();
  });

  test("recorta espacios sobrantes", () => {
    expect(describeVariant({ nombre: " Playera ", color: " Vino ", talla: " 2XG " })).toBe(
      "Playera · Vino · 2XG",
    );
  });
});
