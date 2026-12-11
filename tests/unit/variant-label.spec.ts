import { expect, test } from "@playwright/test";
import { describeVariant } from "@/src/utils/variantLabel";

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

  test("recorta espacios sobrantes", () => {
    expect(describeVariant({ nombre: " Playera ", color: " Vino ", talla: " 2XG " })).toBe(
      "Playera · Vino · 2XG",
    );
  });
});
