import type { Pago, PagoDetalle } from "@/src/features/payments/interfaces/payment.interface";

/** Línea de pago como la manda el listado y el retrieve (EC-904). */
export const pagoLinea = (overrides: Partial<PagoDetalle> = {}): PagoDetalle => ({
  id: 15,
  pago: 12,
  cxp: 40,
  importe_aplicado: "580.00",
  observaciones: null,
  created_at: null,
  factura_proveedor_folio: "A-123",
  ...overrides,
});

/** Pago a proveedor en USD, como lo manda el listado y el retrieve (EC-904). */
export const pagoRow = (overrides: Partial<Pago> = {}): Pago => ({
  id: 12,
  empresa: 1,
  proveedor: 9,
  cuenta_bancaria: 4,
  proveedor_nombre: "TEXTILES DEL BAJIO",
  cuenta_bancaria_alias: "BBVA USD",
  sucursal: 1,
  sucursal_nombre: "MATRIZ",
  sucursal_codigo: "MTZ",
  fecha_pago: "2026-11-12",
  metodo_pago: "Transferencia",
  referencia: "REF-1",
  referencia_operacion: "OP-9",
  total_pagado: "580.00",
  estatus: "Aplicado",
  observaciones: null,
  activo: true,
  created_at: null,
  updated_at: null,
  pago_detalles: [pagoLinea()],
  moneda: 2,
  moneda_nombre: "USD",
  ...overrides,
});
