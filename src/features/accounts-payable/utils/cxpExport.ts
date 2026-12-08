import { exportAmount, exportDate, type ListExportColumn } from "@/src/utils/listExport";
import type { CuentaPorPagarRow } from "../interfaces/accounts-payable.interface";
import {
  getCxpVencimientoSituacion,
  getFacturaProveedorLabel,
  getProveedorLabel,
} from "./cxpLabels";

/** Columnas de la exportación (Excel y PDF) del listado de CxP: una por dato. */
export const CXP_EXPORT_COLUMNS: ListExportColumn<CuentaPorPagarRow>[] = [
  { header: "Fecha", weight: 0.9, text: (r) => exportDate(r.fecha_emision) },
  { header: "Factura", weight: 1.1, text: getFacturaProveedorLabel },
  { header: "Estatus", weight: 0.9, text: (r) => r.estatus },
  { header: "CxP", weight: 0.6, text: (r) => `#${r.id}` },
  { header: "Proveedor", weight: 2, text: getProveedorLabel },
  { header: "Sucursal", weight: 1, text: (r) => r.sucursal_nombre ?? "" },
  { header: "Vencimiento", weight: 0.9, text: (r) => exportDate(r.fecha_vencimiento) },
  { header: "Situación", weight: 1, text: getCxpVencimientoSituacion },
  { header: "Subtotal", weight: 1, text: (r) => exportAmount(r.subtotal) },
  { header: "Descuento", weight: 1, text: (r) => exportAmount(r.descuento) },
  { header: "IVA", weight: 0.9, text: (r) => exportAmount(r.impuestos) },
  { header: "Total", weight: 1, text: (r) => exportAmount(r.total) },
  { header: "Saldo", weight: 1, text: (r) => exportAmount(r.saldo) },
  { header: "Moneda", weight: 0.6, text: (r) => r.moneda_codigo ?? "" },
  { header: "Responsable", weight: 1.5, text: (r) => r.responsable_nombre ?? "" },
];
