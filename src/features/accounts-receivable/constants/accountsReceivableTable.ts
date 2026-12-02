import { dateParam, defineServerTable, positiveIdParam } from "@/src/utils/serverTableParams";

/**
 * Filtros del listado de CxC en la URL, con los nombres de parámetro del
 * backend (`GET /finanzas/cuentas-por-cobrar/`). Mismo molde que
 * `CREDIT_NOTES_TABLE`: solo para LEER y ESCRIBIR la URL (`useUrlFilters`),
 * porque el endpoint devuelve un arreglo plano y `DataTable` busca, ordena y
 * pagina en memoria.
 *
 * - `fecha_inicio`/`fecha_fin` filtran por `fecha_emision` de la CxC, con ambos
 *   extremos incluidos (nunca es nula).
 * - `cliente` es el de la CxC y `vendedor`, el de su factura con la regla de
 *   Facturación. No hay un valor para "sin vendedor" (EC-1016).
 *
 * Un valor inválido en la URL se trata como ausente y un rango invertido
 * descarta ambas fechas: el backend responde `400` a los dos.
 */
export const ACCOUNTS_RECEIVABLE_TABLE = defineServerTable({
  filters: {
    fecha_inicio: dateParam,
    fecha_fin: dateParam,
    cliente: positiveIdParam,
    vendedor: positiveIdParam,
  },
  dateRanges: [{ from: "fecha_inicio", to: "fecha_fin" }],
});
