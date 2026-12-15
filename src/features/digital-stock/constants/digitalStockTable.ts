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
 * Letras mínimas para buscar: `q` va contra índices trigram (SKU y nombres), y
 * con menos de 3 letras el backend no puede usarlos y recorre todo el catálogo.
 */
export const DIGITAL_STOCK_SEARCH_MIN_LENGTH = 3;

/** Pausa (ms) entre la última tecla y la consulta. */
export const DIGITAL_STOCK_SEARCH_DEBOUNCE_MS = 400;

/** Palabras que acepta `q`: con más, el backend responde 400 `{"q": [...]}` (nucleo-erp#1888). */
export const DIGITAL_STOCK_SEARCH_MAX_WORDS = 10;

const searchWords = (value: string): string[] => value.split(/\s+/).filter(Boolean);

/** La búsqueda trae más palabras de las que acepta el backend. */
export const exceedsDigitalStockSearchWords = (value: string): boolean =>
  searchWords(value).length > DIGITAL_STOCK_SEARCH_MAX_WORDS;

/**
 * Una búsqueda más corta que `DIGITAL_STOCK_SEARCH_MIN_LENGTH` cuenta como
 * vacía: no se manda al backend ni llega a la URL. Con más de
 * `DIGITAL_STOCK_SEARCH_MAX_WORDS` palabras se mandan solo las primeras: cada
 * palabra acota (todas deben coincidir), así que nunca se pierde un resultado.
 */
export const digitalStockSearchNormalize = (value: string): string => {
  if (value.length < DIGITAL_STOCK_SEARCH_MIN_LENGTH) return "";
  return exceedsDigitalStockSearchWords(value)
    ? searchWords(value).slice(0, DIGITAL_STOCK_SEARCH_MAX_WORDS).join(" ")
    : value;
};

const digitalStockFilters = {
  solo: enumParam(DIGITAL_STOCK_SOLO_VALUES),
  categoria: positiveIdParam,
  color: positiveIdParam,
  talla: positiveIdParam,
  sucursal: idOrNoneParam(DIGITAL_STOCK_ALL_BRANCHES),
  variantes: variantIdsParam,
};

const digitalStockSearch = { param: "q", normalize: digitalStockSearchNormalize };

/**
 * Contrato del listado con `GET /ventas/stock-digital/` (nucleo-erp #1415):
 * - `q`: por palabras, en cualquier orden; cada una debe estar en el SKU, el
 *   producto o el color (nucleo-erp#1888). Hasta 10 palabras.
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
  filters: digitalStockFilters,
  search: digitalStockSearch,
  pageSizes: [20, 50, 100, 200],
  defaultPageSize: 50,
});

/**
 * Vista por producto (la matriz): el mismo listado con `?agrupar=producto`.
 * `count` y `page_size` cuentan PRODUCTOS (20 por omisión, máximo 50) y cada
 * página trae todos los SKUs de sus productos, con la misma fila y el mismo
 * orden, así que un producto nunca queda partido entre páginas. Los filtros
 * siguen aplicando por SKU (`solo=faltantes` trae solo los faltantes de cada
 * producto). Mismos filtros y búsqueda que `digitalStockTable`: cambiar de
 * vista conserva los criterios de la URL.
 */
export const digitalStockProductTable = defineServerTable({
  filters: digitalStockFilters,
  search: digitalStockSearch,
  pageSizes: [10, 20, 50],
  defaultPageSize: 20,
});

/** `?agrupar=` de la vista por producto. */
export const DIGITAL_STOCK_GROUP_BY_PRODUCT = { agrupar: "producto" } as const;

/** Vista de la pantalla: matriz por producto (la de siempre) o una fila por SKU. */
export type DigitalStockView = "producto" | "sku";

/** `?vista=sku`; sin el parámetro (o con otro valor) es la vista por producto. */
export const DIGITAL_STOCK_VIEW_PARAM = "vista";

export const digitalStockViewFrom = (raw: string | null): DigitalStockView =>
  raw === "sku" ? "sku" : "producto";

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
