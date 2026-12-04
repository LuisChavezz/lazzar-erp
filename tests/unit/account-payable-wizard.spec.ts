import { expect, test } from "@playwright/test";
import { v1_api } from "@/src/api/v1.api";
import { facturasSinCxpQuery } from "@/src/features/accounts-payable/hooks/useFacturasProveedor";
import { createCuentaPorPagarForm } from "@/src/features/accounts-payable/schemas/accounts-payable.schema";
import type { FacturaProveedorBase } from "@/src/features/accounts-payable/interfaces/factura-proveedor.interface";

/**
 * EC-1013 / EC-1033: Paso 1 del alta manual de CxP. Solo facturas Registrada
 * sin NINGUNA CxP, cruzadas por el servidor (`sin_cxp=true`, nucleo-erp#1634;
 * cuenta también las canceladas) en el listado ligero; el Paso 2 arranca con
 * lo que la factura siembra.
 */

const factura = (id: number, estatus: FacturaProveedorBase["estatus"] = "Registrada") =>
  ({
    id,
    estatus,
    folio: `FP-${id}`,
    proveedor: 8,
    proveedor_nombre: "PRUEBA",
    total: "116.00",
    moneda_codigo: "MXN",
    fecha_vencimiento: "2026-12-31",
  }) as FacturaProveedorBase;

test("pide al servidor las Registrada del proveedor sin ninguna CxP, en el listado ligero", async () => {
  const query = facturasSinCxpQuery(8);
  const params = { ligero: true, proveedor: 8, estatus: "Registrada", sin_cxp: true };
  // Bajo el prefijo de facturas de proveedor: sus invalidaciones la alcanzan.
  expect(query.queryKey).toEqual(["facturas-proveedor", params]);

  const originalGet = v1_api.get;
  const calls: unknown[] = [];
  v1_api.get = (async (url: string, config: unknown) => {
    calls.push([url, config]);
    return { data: [factura(1)] };
  }) as typeof v1_api.get;
  try {
    expect((await query.queryFn()).map((f) => f.id)).toEqual([1]);
  } finally {
    v1_api.get = originalGet;
  }
  // Una sola petición: ya no se leen las CxP del proveedor para cruzarlas.
  expect(calls).toEqual([["/finanzas/facturas-proveedor/", { params }]]);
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
