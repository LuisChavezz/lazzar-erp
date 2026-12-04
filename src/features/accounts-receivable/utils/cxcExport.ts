import { exportAmount, exportDate, type ListExportColumn } from "@/src/utils/listExport";
import type { CuentaPorCobrarRow } from "../interfaces/accounts-receivable.interface";
import {
  getClienteLabel,
  getCxcCfdiStateLabel,
  getFacturaLabel,
  getVencimientoSituacion,
} from "./cxcLabels";

/** Columnas de la exportación (Excel y PDF) del listado de CxC: una por dato. */
export const CXC_EXPORT_COLUMNS: ListExportColumn<CuentaPorCobrarRow>[] = [
  { header: "Fecha", weight: 0.9, text: (r) => exportDate(r.fecha_emision) },
  { header: "Factura", weight: 1, text: getFacturaLabel },
  { header: "Estatus", weight: 0.9, text: (r) => r.estatus },
  { header: "CxC", weight: 1, text: (r) => r.folio_cxc },
  { header: "CFDI", weight: 1, text: getCxcCfdiStateLabel },
  { header: "Cliente", weight: 2, text: getClienteLabel },
  { header: "Sucursal", weight: 1, text: (r) => r.sucursal_nombre ?? "" },
  { header: "Vencimiento", weight: 0.9, text: (r) => exportDate(r.fecha_vencimiento) },
  { header: "Situación", weight: 1, text: getVencimientoSituacion },
  { header: "Subtotal", weight: 1, text: (r) => exportAmount(r.subtotal) },
  { header: "Descuento", weight: 1, text: (r) => exportAmount(r.descuento) },
  { header: "IVA", weight: 0.9, text: (r) => exportAmount(r.impuestos) },
  { header: "Total", weight: 1, text: (r) => exportAmount(r.total) },
  { header: "Saldo", weight: 1, text: (r) => exportAmount(r.saldo) },
  { header: "Moneda", weight: 0.6, text: (r) => r.moneda_codigo ?? "" },
  { header: "Vendedor", weight: 1.5, text: (r) => r.vendedor_nombre ?? "" },
];
