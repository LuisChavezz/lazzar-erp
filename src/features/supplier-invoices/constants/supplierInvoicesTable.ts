import { dateParam, defineServerTable, positiveIdParam } from "@/src/utils/serverTableParams";

/**
 * Filtros del listado de facturas de proveedor en la URL (EC-1010), con los
 * nombres de parámetro del backend (`GET /finanzas/facturas-proveedor/`). Mismo
 * molde que `ACCOUNTS_PAYABLE_TABLE`: solo para LEER y ESCRIBIR la URL
 * (`useUrlFilters`), porque el endpoint devuelve un arreglo plano y `DataTable`
 * busca, ordena y pagina en memoria.
 *
 * - `fecha_inicio`/`fecha_fin` filtran por `fecha_emision`, ambos incluidos.
 * - `proveedor` y `responsable` (el `OrdenCompra.usuario`, EC-1021; las de
 *   maquila nunca coinciden) van en la barra.
 * - `salida_maquila` no tiene control en la barra: lo pone el detalle de la SM
 *   y se quita con su chip. Es también lo que deja de funcionar si se renombra:
 *   `supplierInvoicesHref` arma los enlaces de CxP, la SM y la OC con estos
 *   mismos nombres.
 * - Estatus y PDF NO van aquí: se filtran en memoria desde sus encabezados. El
 *   backend ya valida `?estatus=` (un valor fuera del catálogo responde 400,
 *   nucleo-erp#1601), pero el endpoint devuelve el arreglo completo y la tabla
 *   ya busca, ordena y pagina en memoria, así que filtrar las filas cargadas no
 *   necesita otra petición (el patrón de las listas de finanzas, EC-1002). Por
 *   PDF el backend no tiene filtro.
 * - `?factura=` tampoco: no filtra, abre el detalle de esa factura
 *   (`parseSupplierInvoicesFactura`).
 *
 * Un valor inválido en la URL se trata como ausente y un rango invertido
 * descarta ambas fechas: el backend responde `400` a los dos.
 */
export const SUPPLIER_INVOICES_TABLE = defineServerTable({
  filters: {
    fecha_inicio: dateParam,
    fecha_fin: dateParam,
    proveedor: positiveIdParam,
    responsable: positiveIdParam,
    salida_maquila: positiveIdParam,
  },
  dateRanges: [{ from: "fecha_inicio", to: "fecha_fin" }],
});
