import { dateParam, defineServerTable, positiveIdParam } from "@/src/utils/serverTableParams";

/**
 * Filtros del listado de pagos en la URL, con los nombres de parámetro del
 * backend (`GET /finanzas/pagos/`). Mismo molde que `INVOICES_TABLE`: solo para
 * LEER y ESCRIBIR la URL (`useUrlFilters`), porque el endpoint devuelve un
 * arreglo plano y `DataTable` busca, ordena y pagina en memoria.
 *
 * `fecha_inicio`/`fecha_fin` filtran por `fecha_pago` (nunca es nula), con ambos
 * extremos incluidos.
 *
 * Un valor inválido en la URL se trata como ausente y un rango invertido
 * descarta ambas fechas. Las fechas responderían `400`; un `proveedor` no
 * numérico, `500` (nucleo-erp#1517): nunca debe viajar.
 */
export const PAYMENTS_TABLE = defineServerTable({
  filters: {
    fecha_inicio: dateParam,
    fecha_fin: dateParam,
    proveedor: positiveIdParam,
  },
  dateRanges: [{ from: "fecha_inicio", to: "fecha_fin" }],
});
