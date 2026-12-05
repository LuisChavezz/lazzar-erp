import type { Productivity } from "../interfaces/productivity.interface";
import type { ProductivityRow } from "../components/ProductivityColumns";
import { getCumplimiento } from "./compliance";

/**
 * Filas de la tabla: cada registro con la unidad y el cumplimiento ya
 * resueltos (los nombres de empleado y departamento llegan en la respuesta,
 * EC-1036). Una unidad que no está en su catálogo (o cuyo catálogo no ha
 * llegado) se rotula `Unidad #N`, una sola vez: la celda, la opción del filtro
 * de encabezado, la búsqueda y el orden leen ese mismo texto.
 */
export const buildProductivityRows = (
  records: readonly Productivity[],
  unitNameById: ReadonlyMap<number, string>
): ProductivityRow[] =>
  records.map((record) => ({
    ...record,
    unidad_nombre: unitNameById.get(record.meta_unidad) ?? `Unidad #${record.meta_unidad}`,
    cumplimiento: getCumplimiento(record.meta, record.resultado),
  }));
