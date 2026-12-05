import { expect, test } from "@playwright/test";
import {
  buildSkuPreview,
  canGenerateSku,
  hasProscaiKey,
  optionLacksRequiredProscaiKey,
  usesOfficialSku,
} from "@/src/features/product-variant-onboarding/utils/buildSkuPreview";

// Espejo de `_sku_onboarding` (nucleo-erp `catalogo/api/views.py`, EC-1057).
const desarrollo = { codigo: "10000", cod_proscai: "" };
const oficial = { codigo: null, cod_proscai: "A00007" };
const marino = { codigo: "70", cod_proscai: "MAR" };
const ch = { nombre: "CH", cod_proscai: "CH" };

test.describe("SKU estimado del onboarding de variantes (EC-1056)", () => {
  test("con codigo conserva el formato de desarrollo CODIGO-COLOR[-TALLA]", () => {
    expect(buildSkuPreview({ product: desarrollo, color: marino, talla: ch })).toBe("10000-70-CH");
    expect(buildSkuPreview({ product: desarrollo, color: marino, talla: undefined })).toBe(
      "10000-70",
    );
    // Aunque el producto tenga también cod_proscai, manda `codigo`.
    expect(
      buildSkuPreview({
        product: { codigo: "10000", cod_proscai: "B00066" },
        color: marino,
        talla: ch,
      }),
    ).toBe("10000-70-CH");
  });

  test("sin codigo arma el oficial: producto + color + talla, sin separador", () => {
    expect(buildSkuPreview({ product: oficial, color: marino, talla: ch })).toBe("A00007MARCH");
    expect(
      buildSkuPreview({
        product: { codigo: "", cod_proscai: "B00066" },
        color: { codigo: "1", cod_proscai: "M/R" },
        talla: { nombre: "M", cod_proscai: "M" },
      }),
    ).toBe("B00066M/RM");
  });

  test("oficial sin talla (materia prima): producto + color", () => {
    expect(buildSkuPreview({ product: oficial, color: marino, talla: undefined })).toBe("A00007MAR");
  });

  test("usa la clave Proscai de la talla, no su nombre", () => {
    expect(
      buildSkuPreview({
        product: oficial,
        color: marino,
        talla: { nombre: "2XCH", cod_proscai: "2XC" },
      }),
    ).toBe("A00007MAR2XC");
  });

  test("recorta y pasa a mayúsculas cada clave", () => {
    expect(
      buildSkuPreview({
        product: { codigo: null, cod_proscai: " a00007 " },
        color: { codigo: "70", cod_proscai: " mar" },
        talla: { nombre: "2XCH", cod_proscai: "2xc " },
      }),
    ).toBe("A00007MAR2XC");
  });

  test("null si falta una clave que el backend exige", () => {
    // Sin cod_proscai del producto: 400 bajo `producto`.
    expect(
      buildSkuPreview({ product: { codigo: null, cod_proscai: "  " }, color: marino, talla: ch }),
    ).toBeNull();
    // Color sin clave: 400 bajo `color`.
    expect(
      buildSkuPreview({ product: oficial, color: { codigo: "70", cod_proscai: null }, talla: ch }),
    ).toBeNull();
    expect(
      buildSkuPreview({ product: oficial, color: { codigo: "70" }, talla: undefined }),
    ).toBeNull();
    // Talla sin clave: 400 bajo `talla`.
    expect(
      buildSkuPreview({ product: oficial, color: marino, talla: { nombre: "CH", cod_proscai: "" } }),
    ).toBeNull();
  });

  test("null mientras falte el producto o el color", () => {
    expect(buildSkuPreview({ product: undefined, color: marino, talla: ch })).toBeNull();
    expect(buildSkuPreview({ product: oficial, color: undefined, talla: ch })).toBeNull();
  });

  test("ruta oficial, claves y si el backend puede generar el SKU", () => {
    expect(usesOfficialSku(oficial)).toBe(true);
    expect(usesOfficialSku({ codigo: "", cod_proscai: "A00007" })).toBe(true);
    expect(usesOfficialSku(desarrollo)).toBe(false);

    expect(hasProscaiKey({ cod_proscai: " MAR " })).toBe(true);
    expect(hasProscaiKey({ cod_proscai: "  " })).toBe(false);
    expect(hasProscaiKey({ cod_proscai: null })).toBe(false);
    expect(hasProscaiKey({})).toBe(false);

    expect(canGenerateSku(desarrollo)).toBe(true);
    expect(canGenerateSku(oficial)).toBe(true);
    expect(canGenerateSku({ codigo: null, cod_proscai: "" })).toBe(false);
  });
});

test.describe("Colores y tallas sin clave Proscai (EC-1056)", () => {
  test("producto oficial: la opción sin clave se deshabilita y la que tiene clave no", () => {
    expect(optionLacksRequiredProscaiKey(oficial, { cod_proscai: null })).toBe(true);
    expect(optionLacksRequiredProscaiKey(oficial, {})).toBe(true);
    expect(optionLacksRequiredProscaiKey(oficial, marino)).toBe(false);
    expect(optionLacksRequiredProscaiKey({ codigo: "", cod_proscai: "A00007" }, ch)).toBe(false);
  });

  test("una clave vacía o de solo espacios cuenta como faltante", () => {
    expect(optionLacksRequiredProscaiKey(oficial, { cod_proscai: "" })).toBe(true);
    expect(optionLacksRequiredProscaiKey(oficial, { cod_proscai: "   " })).toBe(true);
  });

  test("con codigo o sin producto elegido ninguna opción se deshabilita", () => {
    expect(optionLacksRequiredProscaiKey(desarrollo, { cod_proscai: null })).toBe(false);
    expect(optionLacksRequiredProscaiKey(desarrollo, { cod_proscai: "  " })).toBe(false);
    expect(optionLacksRequiredProscaiKey(undefined, { cod_proscai: null })).toBe(false);
  });

  test("al cambiar a un producto oficial se limpia el color elegido sin clave, no el que la tiene", () => {
    // La misma regla decide la limpieza en `handleProductSelect`.
    const uva = { codigo: "402", cod_proscai: null };
    expect(optionLacksRequiredProscaiKey(oficial, uva)).toBe(true);
    expect(optionLacksRequiredProscaiKey(oficial, marino)).toBe(false);
    expect(optionLacksRequiredProscaiKey(desarrollo, uva)).toBe(false);
  });
});
