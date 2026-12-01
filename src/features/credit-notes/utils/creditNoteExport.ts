import { exportAmount, exportDate, type ListExportColumn } from "@/src/utils/listExport";
import type { NotaCreditoListRow } from "../interfaces/credit-note.interface";
import { getCreditNoteCfdiStateLabel } from "./creditNoteCfdiState";
import { getClienteLabel, getFacturaLabel, getNotaLabel } from "./creditNoteLabels";

/** Columnas de la exportación (Excel y PDF) del listado de notas de crédito. */
export const CREDIT_NOTE_EXPORT_COLUMNS: ListExportColumn<NotaCreditoListRow>[] = [
  { header: "Fecha", weight: 0.9, text: (r) => exportDate(r.fecha_emision) },
  { header: "Factura", weight: 1, text: getFacturaLabel },
  { header: "Estatus", weight: 0.9, text: (r) => r.estatus },
  { header: "Nota", weight: 1, text: getNotaLabel },
  { header: "CFDI", weight: 1, text: getCreditNoteCfdiStateLabel },
  { header: "Cliente", weight: 2, text: getClienteLabel },
  { header: "Motivo", weight: 1.5, text: (r) => r.motivo ?? "" },
  { header: "Subtotal", weight: 1, text: (r) => exportAmount(r.subtotal) },
  { header: "IVA", weight: 0.9, text: (r) => exportAmount(r.impuestos) },
  { header: "Total", weight: 1, text: (r) => exportAmount(r.total) },
  { header: "Moneda", weight: 0.6, text: (r) => r.moneda_nombre ?? "" },
  { header: "Vendedor", weight: 1.5, text: (r) => r.vendedor_nombre ?? "" },
];
