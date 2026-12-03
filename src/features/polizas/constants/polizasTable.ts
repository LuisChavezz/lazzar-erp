import { dateParam, defineServerTable, positiveIdParam } from "@/src/utils/serverTableParams";

/**
 * Filtros del listado de pólizas en la URL, con los nombres de parámetro del
 * backend (`GET /finanzas/polizas/`). Mismo molde que `INVOICES_TABLE`: solo para
 * LEER y ESCRIBIR la URL (`useUrlFilters`), porque el endpoint devuelve un
 * arreglo plano y `DataTable` busca, ordena y pagina en memoria.
 *
 * - `fecha_inicio`/`fecha_fin` filtran por `fecha` con ambos extremos incluidos:
 *   una póliza sin fecha no cumple ningún rango.
 * - `usuario_creacion` es quien dio de alta la póliza, el usuario de
 *   `usuario_creacion_nombre` (EC-1021). No hay un valor para "sin
 *   responsable". La póliza no tiene tercero.
 *
 * Un valor inválido en la URL se trata como ausente y un rango invertido
 * descarta ambas fechas: el backend responde `400` a los dos.
 */
export const POLIZAS_TABLE = defineServerTable({
  filters: {
    fecha_inicio: dateParam,
    fecha_fin: dateParam,
    usuario_creacion: positiveIdParam,
  },
  dateRanges: [{ from: "fecha_inicio", to: "fecha_fin" }],
});
