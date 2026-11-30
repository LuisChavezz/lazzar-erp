import {
  dateParam,
  defineServerTable,
  positiveIdParam,
  type ServerTableFilterValues,
} from "@/src/utils/serverTableParams";

/**
 * Filtros del listado de facturas en la URL, con los nombres de parámetro del
 * backend (`GET /finanzas/facturas/`). Reusa los códecs de las listas en modo
 * servidor solo para LEER y ESCRIBIR la URL (`useUrlFilters`), como las salidas
 * a maquila: el endpoint devuelve un arreglo plano, sin paginar ni buscar, así
 * que la búsqueda, el orden y la página son de `DataTable`, en memoria.
 *
 * - `fecha_desde`/`fecha_hasta` filtran por `fecha_emision`, con ambos extremos
 *   incluidos. Son alias de `fecha_inicio`/`fecha_fin`, y el backend usa ESOS
 *   nombres como clave de sus `400` (EC-1016).
 * - `vendedor` filtra por el `vendedor` de la fila: el de la cotización o, si no
 *   hay, el asignado al cliente. No hay un valor para "sin vendedor" (EC-1016).
 *
 * Un valor inválido en la URL se trata como ausente y un rango invertido
 * descarta ambas fechas: el backend responde `400` a los dos.
 */
export const INVOICES_TABLE = defineServerTable({
  filters: {
    fecha_desde: dateParam,
    fecha_hasta: dateParam,
    cliente: positiveIdParam,
    vendedor: positiveIdParam,
  },
  dateRanges: [{ from: "fecha_desde", to: "fecha_hasta" }],
});

export type InvoiceFilterValues = ServerTableFilterValues<(typeof INVOICES_TABLE)["filters"]>;
