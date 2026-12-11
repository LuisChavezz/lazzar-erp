import { expect, test } from "@playwright/test";
import { purchaseOrderTipoCambioLabel } from "@/src/features/purchase-orders/utils/purchaseOrderTipoCambio";

/** "Tipo de cambio" del detalle de la OC (EC-1091): solo fuera de MXN. */

test("en MXN no se muestra", () => {
  expect(purchaseOrderTipoCambioLabel({ moneda_codigo: "MXN", tipo_cambio: null })).toBeNull();
  expect(purchaseOrderTipoCambioLabel({ moneda_codigo: "mxn", tipo_cambio: "1.000000" })).toBeNull();
});

test("fuera de MXN, canónico y sin perder decimales capturados", () => {
  expect(purchaseOrderTipoCambioLabel({ moneda_codigo: "USD", tipo_cambio: "18.500000" })).toBe("18.50 MXN por USD");
  expect(purchaseOrderTipoCambioLabel({ moneda_codigo: "USD", tipo_cambio: "17.123456" })).toBe(
    "17.123456 MXN por USD",
  );
});

test("orden en otra moneda sin tipo de cambio (anterior a #809)", () => {
  expect(purchaseOrderTipoCambioLabel({ moneda_codigo: "USD", tipo_cambio: null })).toBe("Sin capturar");
});
