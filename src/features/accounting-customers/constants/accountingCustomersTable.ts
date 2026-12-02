import { booleanParam, defineServerTable } from "@/src/utils/serverTableParams";

/**
 * Filtro del listado de Clientes de contabilidad en la URL (EC-1011), con el
 * nombre de parámetro del backend (`GET /finanzas/clientes-contabilidad/`).
 * Solo para LEER y ESCRIBIR la URL (`useUrlFilters`): el endpoint devuelve un
 * arreglo plano y `DataTable` busca, ordena y pagina en memoria.
 *
 * `activo` tiene dos vistas y ninguna es "todos" (el backend no la ofrece):
 * - ausente (o `activo=true`): los ACTIVOS, sin mandar el parámetro;
 * - `activo=false`: los dados de baja.
 * Un valor que no sea `true`/`false` se trata como ausente (`booleanParam`).
 */
export const ACCOUNTING_CUSTOMERS_TABLE = defineServerTable({
  filters: { activo: booleanParam },
});

/** ¿La vista pedida es la de los dados de baja? */
export const isBajasView = (filters: { activo?: boolean }): boolean => filters.activo === false;

/**
 * Parámetros que viajan al servidor y forman la llave: `{ activo: false }` en
 * la vista de bajas y NADA en la de activos (el backend devuelve solo activos
 * sin el parámetro). Así `?activo=true` y la URL limpia comparten una entrada.
 */
export const accountingCustomerListParams = (filters: { activo?: boolean }): { activo?: false } =>
  isBajasView(filters) ? { activo: false } : {};
