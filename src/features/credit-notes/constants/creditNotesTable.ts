import { dateParam, defineServerTable, positiveIdParam } from "@/src/utils/serverTableParams";

/**
 * Filtros del listado de notas de crédito en la URL, con los nombres de
 * parámetro del backend (`GET /finanzas/notas-credito/`). Mismo molde que
 * `INVOICES_TABLE`: solo para LEER y ESCRIBIR la URL (`useUrlFilters`), porque
 * el endpoint devuelve un arreglo plano y `DataTable` busca, ordena y pagina en
 * memoria.
 *
 * - `fecha_inicio`/`fecha_fin` filtran por `fecha_emision`, con ambos extremos
 *   incluidos. Una nota sin fecha no cumple ningún rango.
 * - `cliente` es el de la nota y `vendedor`, el que trae la fila: el de su
 *   factura. No hay un valor para "sin vendedor" (EC-1016).
 *
 * Un valor inválido en la URL se trata como ausente y un rango invertido
 * descarta ambas fechas: el backend responde `400` a los dos.
 */
export const CREDIT_NOTES_TABLE = defineServerTable({
  filters: {
    fecha_inicio: dateParam,
    fecha_fin: dateParam,
    cliente: positiveIdParam,
    vendedor: positiveIdParam,
  },
  dateRanges: [{ from: "fecha_inicio", to: "fecha_fin" }],
});
