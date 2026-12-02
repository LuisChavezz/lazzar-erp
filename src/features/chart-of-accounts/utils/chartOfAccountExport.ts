import type { ListExportColumn } from "@/src/utils/listExport";
import type { CuentaContable } from "../interfaces/chart-of-account.interface";

/** Columnas de la exportación (Excel y PDF) del plan de cuentas. */
export const CHART_OF_ACCOUNT_EXPORT_COLUMNS: ListExportColumn<CuentaContable>[] = [
  { header: "Nombre", weight: 2, text: (r) => r.nombre ?? "" },
  { header: "Código", weight: 0.9, text: (r) => r.codigo ?? "" },
  { header: "Tipo", weight: 0.8, text: (r) => r.tipo },
  { header: "Nivel", weight: 0.5, text: (r) => String(r.nivel) },
  {
    header: "Movimientos",
    weight: 0.9,
    text: (r) => (r.acepta_movimientos ? "Acepta" : "Agrupación"),
  },
  { header: "Estatus", weight: 0.7, text: (r) => (r.activo ? "Activo" : "Inactivo") },
];
