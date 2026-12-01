import { exportAmount, exportDate, type ListExportColumn } from "@/src/utils/listExport";
import type { Pago } from "../interfaces/payment.interface";
import { getPagoFacturaLabels, getPagoLabel, getProveedorLabel } from "./pagoLabels";

/** Columnas de la exportación (Excel y PDF) del listado de pagos. */
export const PAYMENT_EXPORT_COLUMNS: ListExportColumn<Pago>[] = [
  { header: "Fecha", weight: 0.9, text: (r) => exportDate(r.fecha_pago) },
  { header: "Facturas", weight: 1.5, text: (r) => getPagoFacturaLabels(r).join(", ") },
  { header: "Estatus", weight: 0.8, text: (r) => r.estatus },
  { header: "Pago", weight: 0.6, text: getPagoLabel },
  { header: "Proveedor", weight: 1.6, text: getProveedorLabel },
  { header: "Sucursal", weight: 1, text: (r) => r.sucursal_nombre ?? "" },
  { header: "Cuenta", weight: 1.1, text: (r) => r.cuenta_bancaria_alias ?? "" },
  { header: "Método", weight: 1, text: (r) => r.metodo_pago },
  { header: "Referencia", weight: 1, text: (r) => r.referencia ?? "" },
  { header: "Referencia de operación", weight: 1.4, text: (r) => r.referencia_operacion ?? "" },
  { header: "Total", weight: 0.9, text: (r) => exportAmount(r.total_pagado) },
  { header: "Moneda", weight: 0.6, text: (r) => r.moneda_nombre ?? "" },
];
