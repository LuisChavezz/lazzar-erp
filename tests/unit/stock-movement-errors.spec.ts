import { expect, test } from "@playwright/test";
import { parseStockMovementError } from "@/src/features/stock-movements/utils/parseStockMovementError";

/** EC-1027: el 400 de entrada/salida/ajuste se pinta junto a su campo. */

test.describe("forma por índice de nucleo-erp#1601", () => {
  test("cantidad del renglón 0 va a cantidad", () => {
    expect(
      parseStockMovementError({ items: { "0": { cantidad: ["cantidad debe ser > 0 para entradas/salidas."] } } }),
    ).toEqual({
      fieldErrors: { cantidad: "cantidad debe ser > 0 para entradas/salidas." },
      messages: ["cantidad debe ser > 0 para entradas/salidas."],
    });
  });

  test("ubicacion del renglón va a la ubicación de origen", () => {
    expect(
      parseStockMovementError({ items: { "0": { ubicacion: ["Ubicación inválida para el almacén."] } } }).fieldErrors,
    ).toEqual({ ubicacion_origen_id: "Ubicación inválida para el almacén." });
  });

  test("producto y producto_variante van a la variante, sin 'Item #N:'", () => {
    expect(
      parseStockMovementError({ items: { "0": { producto_variante: ["Item #1: producto_variante no encontrado."] } } }),
    ).toEqual({
      fieldErrors: { producto_variante_id: "producto_variante no encontrado." },
      messages: ["producto_variante no encontrado."],
    });
    expect(
      parseStockMovementError({ items: { "0": { producto: ["Item #1: producto no encontrado."] } } }).fieldErrors,
    ).toEqual({ producto_variante_id: "producto no encontrado." });
  });

  test("sku_muestra y variante_produccion van al SKU de muestra", () => {
    for (const campo of ["sku_muestra", "variante_produccion"]) {
      expect(
        parseStockMovementError({ items: { "0": { [campo]: ["Item #1: SKU de muestra no encontrado."] } } }).fieldErrors,
      ).toEqual({ sku_muestra: "SKU de muestra no encontrado." });
    }
  });

  test("non_field_errors va a los dos campos del producto", () => {
    const message = "producto y producto_variante no coinciden.";
    expect(parseStockMovementError({ items: { "0": { non_field_errors: [`Item #1: ${message}`] } } })).toEqual({
      fieldErrors: { producto_variante_id: message, sku_muestra: message },
      messages: [message],
    });
  });

  test("el alias detalle se lee igual", () => {
    expect(parseStockMovementError({ detalle: { "0": { cantidad: ["x"] } } }).fieldErrors).toEqual({ cantidad: "x" });
  });

  test("la lista vacía ya llega en lista", () => {
    const message = "items debe ser una lista no vacía.";
    expect(parseStockMovementError({ items: [message] })).toEqual({
      fieldErrors: { producto_variante_id: message, sku_muestra: message },
      messages: [message],
    });
  });
});

test.describe("formas de antes", () => {
  test("string suelto en items: sin 'Item #N:', a los campos del producto", () => {
    expect(parseStockMovementError({ items: "Item #1: SKU de muestra no encontrado." })).toEqual({
      fieldErrors: {
        producto_variante_id: "SKU de muestra no encontrado.",
        sku_muestra: "SKU de muestra no encontrado.",
      },
      messages: ["SKU de muestra no encontrado."],
    });
  });

  test("ubicacion y almacen en la raíz van a sus campos", () => {
    expect(
      parseStockMovementError({ ubicacion: "Ubicación inválida para el almacén.", almacen: ["Almacén inactivo."] }),
    ).toEqual({
      fieldErrors: { ubicacion_origen_id: "Ubicación inválida para el almacén.", almacen_origen_id: "Almacén inactivo." },
      messages: ["Ubicación inválida para el almacén.", "Almacén inactivo."],
    });
  });

  test("pedido solo va al toast; una llave desconocida también", () => {
    expect(parseStockMovementError({ pedido: "Pedido no encontrado.", detail: "Otro." })).toEqual({
      fieldErrors: {},
      messages: ["Pedido no encontrado.", "Otro."],
    });
  });

  test("cuerpo vacío o no objeto: nada", () => {
    expect(parseStockMovementError({})).toEqual({ fieldErrors: {}, messages: [] });
    expect(parseStockMovementError(["x"])).toEqual({ fieldErrors: {}, messages: [] });
    expect(parseStockMovementError(null)).toEqual({ fieldErrors: {}, messages: [] });
  });
});
