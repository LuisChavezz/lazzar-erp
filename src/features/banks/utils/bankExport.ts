import type { ListExportColumn } from "@/src/utils/listExport";
import type { Banco } from "../interfaces/bank.interface";

/** Columnas de la exportación (Excel y PDF) del catálogo de bancos. */
export const BANK_EXPORT_COLUMNS: ListExportColumn<Banco>[] = [
  { header: "Nombre", weight: 1.6, text: (r) => r.nombre ?? "" },
  { header: "Código", weight: 0.7, text: (r) => r.codigo ?? "" },
  { header: "SWIFT", weight: 0.9, text: (r) => r.swift ?? "" },
  { header: "Observaciones", weight: 2, text: (r) => r.observaciones ?? "" },
  { header: "Estatus", weight: 0.7, text: (r) => (r.activo ? "Activo" : "Inactivo") },
];
