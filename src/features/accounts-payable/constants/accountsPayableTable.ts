import { dateParam, defineServerTable, positiveIdParam } from "@/src/utils/serverTableParams";

/**
 * Filtros del listado de CxP en la URL, con los nombres de parámetro del
 * backend (`GET /finanzas/cuentas-por-pagar/`). Mismo molde que
 * `ACCOUNTS_RECEIVABLE_TABLE`: solo para LEER y ESCRIBIR la URL
 * (`useUrlFilters`), porque el endpoint devuelve un arreglo plano y `DataTable`
 * busca, ordena y pagina en memoria.
 *
 * - `fecha_inicio`/`fecha_fin` filtran por `fecha_emision` de la CxP, con ambos
 *   extremos incluidos (nunca es nula).
 * - `proveedor` es el de la CxP y `responsable`, el `OrdenCompra.usuario` de su
 *   factura (EC-1021). No hay un valor para "sin responsable": las de maquila
 *   nunca coinciden.
 * - El estatus NO va aquí: se filtra en memoria desde su encabezado. El
 *   backend ya valida `?estatus=` (un valor fuera del catálogo responde 400,
 *   nucleo-erp#1601), pero el endpoint devuelve el arreglo completo y la tabla
 *   ya busca, ordena y pagina en memoria: filtrar las filas cargadas no
 *   necesita otra petición (el patrón de las listas de finanzas, EC-1002).
 *
 * Un valor inválido en la URL se trata como ausente y un rango invertido
 * descarta ambas fechas: el backend responde `400` a los dos.
 */
export const ACCOUNTS_PAYABLE_TABLE = defineServerTable({
  filters: {
    fecha_inicio: dateParam,
    fecha_fin: dateParam,
    proveedor: positiveIdParam,
    responsable: positiveIdParam,
  },
  dateRanges: [{ from: "fecha_inicio", to: "fecha_fin" }],
});
