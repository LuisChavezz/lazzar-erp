import { exportAmount, exportDate, type ListExportColumn } from "@/src/utils/listExport";
import type { FacturaProveedorBase, FacturaProveedorLigera } from "../interfaces/supplier-invoice.interface";
import { SUPPLIER_INVOICE_PDF_STATE_CONFIG, supplierInvoicePdfState } from "../constants/supplierInvoiceStatus";
import { supplierInvoiceRelatedDocument } from "./supplierInvoiceLabels";

/** El folio de la factura o, sin folio (la de maquila nace sin él), su `#id`. */
export const supplierInvoiceFolioLabel = (factura: Pick<FacturaProveedorBase, "id" | "folio">): string =>
  factura.folio?.trim() || `#${factura.id}`;

/**
 * Columnas de la exportación (Excel y PDF) del listado de facturas de
 * proveedor (EC-1010): una por dato, en el orden de la tabla. Lo que falta sale
 * vacío, nunca "null"; un importe ausente es una celda vacía y un cero real se
 * conserva (`exportAmount`).
 */
export const SUPPLIER_INVOICE_EXPORT_COLUMNS: ListExportColumn<FacturaProveedorLigera>[] = [
  { header: "Fecha", weight: 0.9, text: (r) => exportDate(r.fecha_emision) },
  { header: "OC / SM", weight: 1.1, text: (r) => supplierInvoiceRelatedDocument(r).label },
  { header: "Estatus", weight: 0.9, text: (r) => r.estatus },
  { header: "Factura", weight: 1.1, text: supplierInvoiceFolioLabel },
  {
    header: "PDF",
    weight: 0.7,
    text: (r) => SUPPLIER_INVOICE_PDF_STATE_CONFIG[supplierInvoicePdfState(r)].label ?? "",
  },
  { header: "Recepción", weight: 0.9, text: (r) => r.recepcion_folio ?? "" },
  { header: "Proveedor", weight: 2, text: (r) => r.proveedor_nombre?.trim() || `Proveedor #${r.proveedor}` },
  { header: "Vencimiento", weight: 0.9, text: (r) => exportDate(r.fecha_vencimiento) },
  { header: "Subtotal", weight: 1, text: (r) => exportAmount(r.subtotal) },
  { header: "IVA", weight: 0.9, text: (r) => exportAmount(r.impuestos) },
  { header: "Total", weight: 1, text: (r) => exportAmount(r.total) },
  { header: "Moneda", weight: 0.6, text: (r) => r.moneda_codigo ?? "" },
  { header: "Responsable", weight: 1.5, text: (r) => r.responsable_nombre ?? "" },
];
