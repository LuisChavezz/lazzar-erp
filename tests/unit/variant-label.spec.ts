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

  test("no repite la talla con que termina el nombre de la variante", () => {
    // Celda del empaque: el nombre de la variante ya trae color y talla.
    expect(
      describeVariant({ nombre: "CHALECO TOKIO CABALLERO - MARINO - G", color: "MARINO", talla: "G" }),
    ).toBe("CHALECO TOKIO CABALLERO - MARINO - G");
    expect(describeVariant({ nombre: "Playera Azul CH", color: "Azul", talla: "ch" })).toBe("Playera Azul CH");
  });

  test("una letra de la talla dentro de otra palabra no cuenta", () => {
    expect(describeVariant({ nombre: "CHALECO TOKIO - MARINO", color: null, talla: "M" })).toBe(
      "CHALECO TOKIO - MARINO · M",
    );
    expect(describeVariant({ nombre: "CHALECO MARINO", color: "MARINO", talla: "M" })).toBe("CHALECO MARINO · M");
  });

  test("sin la talla en el nombre, la agrega", () => {
    expect(describeVariant({ nombre: "CHALECO TOKIO CABALLERO", color: "MARINO", talla: "G" })).toBe(
      "CHALECO TOKIO CABALLERO · MARINO · G",
    );
    // Las etiquetas que pasan "talla M" no cambian.
    expect(describeVariant({ nombre: "PLAYERA P500", color: "ROJO", talla: "talla M" })).toBe(
      "PLAYERA P500 · ROJO · talla M",
    );
  });

  test("recorta espacios sobrantes", () => {
    expect(describeVariant({ nombre: " Playera ", color: " Vino ", talla: " 2XG " })).toBe(
      "Playera · Vino · 2XG",
    );
  });
});
