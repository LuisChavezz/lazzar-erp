import { expect, test } from "@playwright/test";
import { facturasSinCuentaPorPagar } from "@/src/features/accounts-payable/utils/accountPayableWizard";
import { createCuentaPorPagarForm } from "@/src/features/accounts-payable/schemas/accounts-payable.schema";
import type { FacturaProveedor } from "@/src/features/accounts-payable/interfaces/factura-proveedor.interface";

/**
 * EC-1013: Paso 1 del alta manual de CxP. Solo facturas Registrada sin NINGUNA
 * CxP (la unicidad del backend cuenta también las canceladas); el Paso 2 arranca
 * con lo que la factura siembra.
 */

const factura = (id: number, estatus: FacturaProveedor["estatus"] = "Registrada") =>
  ({
    id,
    estatus,
    folio: `FP-${id}`,
    proveedor: 8,
    proveedor_nombre: "PRUEBA",
    total: "116.00",
    moneda_codigo: "MXN",
    fecha_vencimiento: "2026-12-31",
  }) as FacturaProveedor;

test("ofrece solo facturas Registrada sin ninguna cuenta por pagar", () => {
  const facturas = [factura(1), factura(2), factura(3, "Borrador"), factura(4)];
  // La 2 tiene una CxP (aunque esté cancelada).
  expect(facturasSinCuentaPorPagar(facturas, [{ factura_proveedor: 2 }]).map((f) => f.id)).toEqual([
    1, 4,
  ]);
});

test("el Paso 2 arranca con proveedor, total y vencimiento de la factura", () => {
  expect(createCuentaPorPagarForm(factura(5))).toEqual({
    factura_proveedor: 5,
    proveedor: 8,
    total: "116.00",
    factura_proveedor_folio: "FP-5",
    proveedor_nombre: "PRUEBA",
    moneda_codigo: "MXN",
    fecha_vencimiento: "2026-12-31",
    observaciones: "",
  });
});
