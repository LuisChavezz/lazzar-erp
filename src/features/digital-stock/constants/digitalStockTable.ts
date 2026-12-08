import {
  defineServerTable,
  enumParam,
  idOrNoneParam,
  positiveIdParam,
  type ServerTableFilterValues,
  type ServerTableParam,
} from "@/src/utils/serverTableParams";
import { STOCK_DIGITAL_QUERY_KEY } from "@/src/constants/stockQueryKeys";
import { MAX_VARIANTES_POR_PETICION } from "../utils/digitalStockByVariants";

/**
 * Prefijo de las consultas del stock digital (lista y detalle). Vive en
 * `stockQueryKeys` para que `invalidateStockQueries` lo relea tras un picking,
 * un traspaso, una cancelación de pedido…
 */
export const DIGITAL_STOCK_KEY = STOCK_DIGITAL_QUERY_KEY;

/** Módulo que monta la pantalla: decide el origen de los folios y los textos. */
export type DigitalStockModule = "sales" | "operations";

/** Valores de `?solo=` que acepta el backend (`FILTROS_SOLO`). */
export const DIGITAL_STOCK_SOLO_VALUES = [
  "disponibles",
  "faltantes",
  "comprometidos",
  "entradas",
  "existencia",
] as const;

export type DigitalStockSoloValue = (typeof DIGITAL_STOCK_SOLO_VALUES)[number];

/**
 * `?sucursal=todas`: el usuario eligió "Todas las sucursales" a propósito. Es un
 * valor solo de la URL: `digitalStockRequest` lo quita antes de consultar (el
 * backend no lo conoce). Existe para que esa elección sobreviva a una recarga o
 * a volver atrás, porque SIN `sucursal` la pantalla preselecciona la sucursal
 * del workspace (EC-1069).
 */
export const DIGITAL_STOCK_ALL_BRANCHES = "todas";

/** Valor del filtro de sucursal: un id, o "todas" (elegido a propósito). */
export type DigitalStockSucursalFilter = number | typeof DIGITAL_STOCK_ALL_BRANCHES;

/**
 * `?variantes=3,1,2`: ids de variante separados por coma, de 1 a 200 distintos
 * (el tope del backend, que responde 400 con más). Se normalizan (sin repetidos
 * y en orden) para que el mismo conjunto dé la misma URL y la misma llave. Un
 * id que no sea entero positivo, una lista vacía o una de más de 200 invalidan
 * el valor entero, que se trata como ausente: nunca se recorta.
 */
export const variantIdsParam: ServerTableParam<number[]> = {
  parse: (raw) => {
    const parts = raw.split(",").map((part) => part.trim());
    if (parts.some((part) => !/^\d+$/.test(part))) return null;
    const ids = [...new Set(parts.map(Number))];
    if (ids.some((id) => !Number.isSafeInteger(id) || id <= 0)) return null;
    if (ids.length > MAX_VARIANTES_POR_PETICION) return null;
    return ids.sort((a, b) => a - b);
  },
  serialize: (ids) => ids.join(","),
};

/**
 * Contrato del listado con `GET /ventas/stock-digital/` (nucleo-erp #1415):
 * - `q`: SKU, nombre de la variante o del producto.
 * - `solo`: ver `DIGITAL_STOCK_SOLO_VALUES`; su ausencia significa "todos".
 * - `categoria`, `color`, `talla`: ids enteros.
 * - `sucursal`: id entero, o `DIGITAL_STOCK_ALL_BRANCHES` (solo de la URL).
 * - `variantes`: los SKUs de un pedido ("Ver stock digital" desde el pedido,
 *   EC-1069); ver `variantIdsParam`.
 * - Sin `ordering`: el orden es fijo (`sku, pk`) y el endpoint ignora `?ordering`.
 * - Paginación `page`/`page_size` (máx. 200 en el backend; uno mayor se recorta).
 *
 * `producto` también existe en el endpoint, pero esta pantalla no lo ofrece.
 */
export const digitalStockTable = defineServerTable({
  filters: {
    solo: enumParam(DIGITAL_STOCK_SOLO_VALUES),
    categoria: positiveIdParam,
    color: positiveIdParam,
    talla: positiveIdParam,
    sucursal: idOrNoneParam(DIGITAL_STOCK_ALL_BRANCHES),
    variantes: variantIdsParam,
  },
  search: { param: "q" },
  pageSizes: [20, 50, 100, 200],
  defaultPageSize: 50,
});

export type DigitalStockFilterValues = ServerTableFilterValues<
  (typeof digitalStockTable)["filters"]
>;

export type DigitalStockFilterKey = keyof DigitalStockFilterValues;

/** Atajos de `?solo=`, en el orden en que se muestran. */
export const DIGITAL_STOCK_SOLO_CHIPS: ReadonlyArray<{
  value: DigitalStockSoloValue;
  label: string;
  dotClassName: string;
}> = [
  { value: "disponibles", label: "Disponibles", dotClassName: "bg-emerald-500" },
  { value: "faltantes", label: "Faltantes", dotClassName: "bg-rose-500" },
  { value: "comprometidos", label: "Comprometidos", dotClassName: "bg-amber-500" },
  { value: "entradas", label: "Con entradas", dotClassName: "bg-indigo-500" },
  { value: "existencia", label: "Con existencia", dotClassName: "bg-sky-500" },
];

/** Llave del chip "Todos" (sin `?solo=`). */
export const DIGITAL_STOCK_SOLO_ALL = "todos";

/** Texto de la columna de existencia: deja claro que solo es ALM-00. */
export const EXISTENCIA_ALM00_LABEL = "Existencia ALM-00";

/**
 * Explicación de la existencia ALM-00. Solo en Mesa de Control se compara con
 * "Existencias, Producción y Compras": en Ventas esa pantalla no existe.
 */
export const existenciaAlm00Hint = (module: DigitalStockModule): string =>
  module === "operations"
    ? "Piezas en ALM-00, el almacén de surtido de los pedidos. No incluye otros almacenes de producto terminado, por eso puede diferir de \"Existencias, Producción y Compras\"."
    : "Piezas en ALM-00, el almacén de surtido de los pedidos. No incluye otros almacenes de producto terminado.";
