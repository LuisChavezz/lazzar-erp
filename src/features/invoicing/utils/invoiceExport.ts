import { exportAmount, exportDate, type ListExportColumn } from "@/src/utils/listExport";
import { INVOICE_STATUS_CONFIG } from "../constants/invoiceStatus";
import type { InvoiceListRow } from "../interfaces/invoice.interface";
import { getInvoiceCfdiStateLabel } from "./invoiceCfdiState";

/** Columnas de la exportación (Excel y PDF) del listado de facturas. */
export const INVOICE_EXPORT_COLUMNS: ListExportColumn<InvoiceListRow>[] = [
  { header: "Fecha", weight: 0.9, text: (r) => exportDate(r.fecha_emision) },
  { header: "Vencimiento", weight: 0.9, text: (r) => exportDate(r.fecha_vencimiento) },
  { header: "Pedido", weight: 1, text: (r) => r.pedido_folio ?? "" },
  { header: "Estatus", weight: 0.9, text: (r) => INVOICE_STATUS_CONFIG[r.estatus]?.label ?? r.estatus },
  { header: "Factura", weight: 1, text: (r) => r.folio || `#${r.id}` },
  { header: "CFDI", weight: 1, text: (r) => getInvoiceCfdiStateLabel(r) },
  { header: "Cliente", weight: 2.2, text: (r) => r.cliente_nombre || `Cliente #${r.cliente}` },
  { header: "Subtotal", weight: 1, text: (r) => exportAmount(r.subtotal) },
  { header: "IVA", weight: 0.9, text: (r) => exportAmount(r.impuestos) },
  { header: "Total", weight: 1, text: (r) => exportAmount(r.total) },
  { header: "Moneda", weight: 0.6, text: (r) => r.moneda_nombre },
  { header: "Vendedor", weight: 1.5, text: (r) => r.vendedor_nombre ?? "" },
];
