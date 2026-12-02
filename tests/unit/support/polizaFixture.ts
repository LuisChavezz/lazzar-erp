import type { Poliza, PolizaDetalle } from "@/src/features/polizas/interfaces/poliza.interface";

/** Movimiento de póliza como lo mandan el listado y el retrieve (EC-904). */
export const polizaLinea = (overrides: Partial<PolizaDetalle> = {}): PolizaDetalle => ({
  id: 1,
  poliza: 899,
  cuenta_contable: 10,
  centro_costo: null,
  cargo: "100.00",
  abono: "0.00",
  referencia: null,
  observaciones: null,
  orden: 1,
  factura: null,
  factura_proveedor: null,
  pago: null,
  cobro: null,
  movimiento_bancario: null,
  cuenta_contable_codigo: "1105",
  cuenta_contable_nombre: "Clientes",
  ...overrides,
});

/** Póliza de una factura, como la mandan el listado y el retrieve (EC-1014). */
export const polizaRow = (overrides: Partial<Poliza> = {}): Poliza => ({
  id: 899,
  empresa: 1,
  sucursal: 1,
  centro_costo: null,
  folio: "POL-000001",
  folio_consecutivo: 1,
  tipo: "Diario",
  fecha: "2026-11-17",
  concepto: "QA-CONT-01",
  estatus: "Contabilizada",
  usuario_creacion: 1,
  usuario_creacion_nombre: "Ana Ruiz",
  poliza_reversa_de: null,
  origen_tipo: "Factura",
  origen_id: 75,
  origen_folio: "F-00012",
  activo: true,
  total_cargos: "100.00",
  total_abonos: "100.00",
  cuadre_correcto: true,
  poliza_detalles: [
    polizaLinea({
      id: 2,
      orden: 2,
      cargo: "0.00",
      abono: "100.00",
      cuenta_contable_codigo: "4100",
      cuenta_contable_nombre: "Ventas",
    }),
    polizaLinea(),
  ],
  ...overrides,
});

/**
 * La misma póliza como la responden el alta, `contabilizar/` y `cancelar/`
 * (`PolizaSerializer`): sin `origen_folio`, `usuario_creacion_nombre` ni las
 * cuentas de sus movimientos.
 */
export const polizaWriteResponse = (overrides: Partial<Poliza> = {}): Poliza => {
  const response = polizaRow(overrides);
  delete response.origen_folio;
  delete response.usuario_creacion_nombre;
  response.poliza_detalles = response.poliza_detalles.map((line) => {
    const copy = { ...line };
    delete copy.cuenta_contable_codigo;
    delete copy.cuenta_contable_nombre;
    return copy;
  });
  return response;
};
