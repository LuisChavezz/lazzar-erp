import type { Cobro, CobroDetalle } from "@/src/features/collections/interfaces/collection.interface";

/** Línea de cobro como la mandan el listado y el retrieve (EC-904). */
export const cobroLinea = (overrides: Partial<CobroDetalle> = {}): CobroDetalle => ({
  id: 60,
  cobro: 18,
  cxc: 28,
  importe_aplicado: "50.00",
  observaciones: null,
  created_at: "2026-10-22T12:00:00-06:00",
  factura_id: 75,
  factura_folio: "F-00072",
  ...overrides,
});

/**
 * Cobro aplicado en USD y sin REP, de facturas PPD (`facturas_ppd`, EC-1108),
 * como lo mandan el listado y el retrieve.
 */
export const cobroRow = (overrides: Partial<Cobro> = {}): Cobro => ({
  id: 18,
  empresa: 1,
  cliente: 43,
  cliente_nombre: "TEXTILES DEL BAJIO",
  cuenta_bancaria: 3,
  cuenta_bancaria_alias: "BANORTE USD",
  cuenta_bancaria_moneda_codigo: "USD",
  cuenta_bancaria_activo: true,
  sucursal: 1,
  sucursal_nombre: "MATRIZ",
  sucursal_codigo: "MTZ",
  fecha_cobro: "2026-10-22",
  metodo_pago: "Transferencia",
  referencia: "Autorizacion TPV",
  referencia_operacion: "OP-9",
  total_cobrado: "50.00",
  moneda: 2,
  tipo_cambio: "18.500000",
  folio: "COB-00001",
  estatus: "Aplicado",
  observaciones: null,
  activo: true,
  rep_uuid: null,
  rep_facturama_id: null,
  rep_fecha_timbrado: null,
  rep_pendiente: false,
  rep_cancelacion_solicitada: false,
  rep_cancelacion_motivo: null,
  rep_cancelacion_en_curso_desde: null,
  rep_cancelado_uuid: null,
  rep_fecha_cancelacion: null,
  facturas_ppd: true,
  created_at: "2026-10-22T12:00:00-06:00",
  updated_at: "2026-10-22T12:05:00-06:00",
  cobro_detalles: [cobroLinea()],
  ...overrides,
});
