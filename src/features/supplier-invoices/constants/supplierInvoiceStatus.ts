import type { StatusBadgeConfigEntry } from "@/src/components/StatusBadge";
import type { FacturaProveedorEstatus } from "../interfaces/supplier-invoice.interface";

/**
 * Presentación del `estatus` de la factura de proveedor. Llaves = valores CRUDOS
 * del backend.
 *
 * `Registrada` va en ámbar, como la nota de crédito `Emitida`: no es un estado
 * "todo bien" sino el que tiene efecto contable (generó una cuenta por pagar y
 * congeló los importes).
 */
export const FACTURA_PROVEEDOR_ESTATUS_CONFIG: Record<
  FacturaProveedorEstatus,
  StatusBadgeConfigEntry
> = {
  Borrador: {
    cls: "bg-slate-50 text-slate-600 dark:bg-slate-500/10 dark:text-slate-400",
    dot: "bg-slate-400",
  },
  Registrada: {
    cls: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400",
    dot: "bg-amber-500",
  },
  Cancelada: {
    cls: "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-400",
    dot: "bg-rose-500",
  },
};


/** Estado secundario de la factura (EC-1010): ¿tiene adjunto el PDF del proveedor? */
export type SupplierInvoicePdfState = "con_pdf" | "sin_pdf";

/** `tiene_pdf_adjunto` como estado secundario, el que va bajo el folio. */
export const supplierInvoicePdfState = (factura: { tiene_pdf_adjunto: boolean }): SupplierInvoicePdfState =>
  factura.tiene_pdf_adjunto ? "con_pdf" : "sin_pdf";

/**
 * Presentación del PDF bajo el folio, como el CFDI en Facturación. "Sin PDF"
 * en gris y no en alerta: sin él la factura se registra igual; solo no se puede
 * descargar el documento fusionado.
 */
export const SUPPLIER_INVOICE_PDF_STATE_CONFIG: Record<SupplierInvoicePdfState, StatusBadgeConfigEntry> = {
  con_pdf: {
    label: "Con PDF",
    cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400",
    dot: "bg-emerald-500",
  },
  sin_pdf: {
    label: "Sin PDF",
    cls: "bg-slate-100 text-slate-600 dark:bg-slate-500/15 dark:text-slate-300",
    dot: "bg-slate-400",
  },
};
