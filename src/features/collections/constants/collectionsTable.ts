import { dateParam, defineServerTable, positiveIdParam } from "@/src/utils/serverTableParams";

/**
 * Filtros del listado de cobros en la URL, con los nombres de parámetro del
 * backend (`GET /finanzas/cobros/`). Mismo molde que `PAYMENTS_TABLE`: solo para
 * LEER y ESCRIBIR la URL (`useUrlFilters`), porque el endpoint devuelve un
 * arreglo plano y `DataTable` busca, ordena y pagina en memoria.
 *
 * `fecha_inicio`/`fecha_fin` filtran por `fecha_cobro` (nunca es nula), con ambos
 * extremos incluidos.
 *
 * Un valor inválido en la URL se trata como ausente y un rango invertido
 * descarta ambas fechas: el backend los rechazaría con `400`.
 */
export const COLLECTIONS_TABLE = defineServerTable({
  filters: {
    fecha_inicio: dateParam,
    fecha_fin: dateParam,
    cliente: positiveIdParam,
  },
  dateRanges: [{ from: "fecha_inicio", to: "fecha_fin" }],
});
