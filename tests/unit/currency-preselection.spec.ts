import { expect, test } from "@playwright/test";
import { findLocalCurrencyId } from "@/src/features/currency/utils/currencyLookup";
import { decideLateFieldDefault } from "@/src/utils/lateFieldDefault";

/**
 * EC-1069: MXN preseleccionada en la orden de compra, la CxC pendiente, el
 * proveedor y la cuenta bancaria. Se identifica por `codigo_iso` del catálogo,
 * nunca por un id fijo, y solo si no hay ambigüedad.
 */

const moneda = (id: number, codigo_iso: string, activo = true) => ({ id, codigo_iso, activo });

test.describe("findLocalCurrencyId", () => {
  test("la MXN activa del catálogo, sea cual sea su id", () => {
    expect(findLocalCurrencyId([moneda(4, "USD"), moneda(9, "MXN"), moneda(2, "EUR")])).toBe(9);
  });

  test("tolera mayúsculas y espacios en el código", () => {
    expect(findLocalCurrencyId([moneda(3, " mxn ")])).toBe(3);
  });

  test("una MXN inactiva no cuenta", () => {
    expect(findLocalCurrencyId([moneda(1, "MXN", false), moneda(2, "USD")])).toBeNull();
    expect(findLocalCurrencyId([moneda(1, "MXN", false), moneda(5, "MXN")])).toBe(5);
  });

  test("con dos MXN activas (global y de la empresa) no se elige ninguna", () => {
    expect(findLocalCurrencyId([moneda(1, "MXN"), moneda(7, "MXN")])).toBeNull();
  });

  test("catálogo sin MXN, vacío o sin cargar: nada", () => {
    expect(findLocalCurrencyId([moneda(4, "USD")])).toBeNull();
    expect(findLocalCurrencyId([])).toBeNull();
    expect(findLocalCurrencyId(undefined)).toBeNull();
  });

  test("catálogos sin `activo` (el de la OC solo trae activas) cuentan como activas", () => {
    expect(findLocalCurrencyId([{ id: 6, codigo_iso: "MXN" }])).toBe(6);
  });
});

test.describe("preselección de la moneda en el formulario", () => {
  test("alta: con el campo vacío se coloca MXN", () => {
    expect(decideLateFieldDefault({ defaultValue: 9, appliedFor: null, current: 0, empty: 0 }).apply).toBe(true);
  });

  test("edición: el formulario pasa `null` y la moneda cargada se conserva", () => {
    expect(decideLateFieldDefault({ defaultValue: null, appliedFor: null, current: 4, empty: 0 }).apply).toBe(false);
  });

  test("el usuario ya eligió otra: no se pisa", () => {
    expect(decideLateFieldDefault({ defaultValue: 9, appliedFor: null, current: 4, empty: 0 }).apply).toBe(false);
  });
});
