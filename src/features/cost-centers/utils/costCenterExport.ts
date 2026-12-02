import type { ListExportColumn } from "@/src/utils/listExport";
import type { CostCenter } from "../interfaces/cost-center.interface";

/** Columnas de la exportación (Excel y PDF) del catálogo de centros de costo. */
export const COST_CENTER_EXPORT_COLUMNS: ListExportColumn<CostCenter>[] = [
  { header: "Nombre", weight: 1.6, text: (r) => r.nombre ?? "" },
  { header: "Código", weight: 0.8, text: (r) => r.codigo ?? "" },
  { header: "Descripción", weight: 2.2, text: (r) => r.descripcion ?? "" },
  { header: "Estatus", weight: 0.7, text: (r) => (r.activo ? "Activo" : "Inactivo") },
];
