import type { Productivity } from "../interfaces/productivity.interface";
import type { ProductivityRow } from "../components/ProductivityColumns";
import { getCumplimiento } from "./compliance";

/**
 * Filas de la tabla: cada registro con su cumplimiento ya calculado. Los
 * nombres (empleado, departamento y unidad) llegan en la respuesta (EC-1036,
 * EC-1147).
 */
export const buildProductivityRows = (records: readonly Productivity[]): ProductivityRow[] =>
  records.map((record) => ({
    ...record,
    cumplimiento: getCumplimiento(record.meta, record.resultado),
  }));
