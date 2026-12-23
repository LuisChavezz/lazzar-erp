import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import { defineServerTable, enumParam, serverTableDefaultQuery } from "@/src/utils/serverTableParams";
import { SUPPLIER_TYPES } from "../constants/supplierTypes";
import type { Supplier } from "../interfaces/supplier.interface";
import { getSuppliersPage } from "../services/actions";

/**
 * Prefijo de la tabla de proveedores: vive en `["suppliers", "list", params]`.
 * El CATÁLOGO completo sigue en la llave exacta `["suppliers"]` (`useSuppliers`,
 * que leen formularios y selectores; `useSupplier` y `useDeleteSupplier` lo
 * tratan como `Supplier[]`), y esta tabla nunca la escribe. Alta, edición y
 * baja ya invalidan el prefijo `["suppliers"]`, así que refrescan las dos.
 */
export const SUPPLIERS_TABLE_KEY = ["suppliers"] as const;

/**
 * Contrato del listado con `GET /terceros/proveedores/` (nucleo-erp #863 y #1962).
 *
 * - Búsqueda (`search`: código, nombre, razón social y RFC), orden y un filtro
 *   por tipo (`clasificacion`). El endpoint acepta varios tipos unidos con OR;
 *   la tabla ofrece uno a la vez, el del encabezado (EC-1173).
 * - `activo` no se envía: el default del backend lista solo activos, como
 *   antes (la baja de un proveedor lo saca del listado).
 * - `ordering`: los campos de las columnas, todos en la lista blanca del
 *   backend; el default reproduce el suyo (`-fecha_alta, -id`).
 */
export const suppliersTable = defineServerTable({
  filters: { clasificacion: enumParam(SUPPLIER_TYPES) },
  search: { param: "search" },
  ordering: {
    fields: ["nombre", "razon_social", "rfc", "email"],
    default: "-fecha_alta",
    tiebreaker: "-id",
  },
});

// A nivel de módulo: una referencia estable entre renders.
export const suppliersAdapter = limitOffsetAdapter<Supplier>();

/**
 * Vista por defecto de la tabla de proveedores, SIN React: para el prefetch de
 * su tarjeta de Configuración, que importa este módulo bajo demanda.
 */
export const suppliersTableDefaultQuery = () =>
  serverTableDefaultQuery({
    definition: suppliersTable,
    adapter: suppliersAdapter,
    queryKey: SUPPLIERS_TABLE_KEY,
    queryFn: getSuppliersPage,
  });
