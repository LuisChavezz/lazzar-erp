import { ColumnDef, createColumnHelper } from "@tanstack/react-table";
import type { SatCodeOption } from "../interfaces/sat-code-option.interface";

const columnHelper = createColumnHelper<SatCodeOption>();

/**
 * Columnas del listado de un catálogo SAT en Configuración (EC-1059). Sin
 * "Estado": el endpoint solo devuelve claves activas, así que siempre decía
 * "Activo". Cada columna ordena por su campo del backend (`serverSort`).
 */
export const satCodeColumns = [
  columnHelper.accessor("codigo", {
    header: "Código",
    meta: { label: "Código", serverSort: "codigo" },
    cell: (info) => (
      <span className="font-mono text-slate-600 dark:text-slate-300">{info.getValue()}</span>
    ),
  }),
  columnHelper.accessor("descripcion", {
    header: "Descripción",
    meta: { label: "Descripción", serverSort: "descripcion" },
    cell: (info) => (
      <span className="text-slate-600 dark:text-slate-300 font-medium">{info.getValue()}</span>
    ),
  }),
] as ColumnDef<SatCodeOption>[];
