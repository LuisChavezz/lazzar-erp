import type { Size } from "../interfaces/size.interface";

/**
 * Orden de tallas de chica a grande SIN escala propia: la posición de cada talla
 * en el catálogo completo `GET /catalogo/talla/?activo=todos`
 * (`useSizeOrderCatalog`, llave `["sizes", "all"]`; nucleo-erp#1924), que el
 * backend entrega en su orden canónico (`talla_sort_key`: …2XCH, XCH, CH, M, G,
 * XG, 2XG…, pares, impares, `UNI`, desconocidas; EC-1080). El backend es la única
 * fuente del orden: el front no mantiene una escala.
 *
 * Solo para listas de tallas que ARMA el front (opciones de un filtro, la unión de
 * varios mapas, variantes de un buscador sin orden de talla). Lo que el backend ya
 * entrega en orden de talla (detalle de pedido y cotización, Programar pedido,
 * órdenes de producción, Stock digital) se pinta tal cual llega.
 *
 * Ese catálogo incluye las tallas INACTIVAS en su lugar: una talla dada de baja
 * que siga en existencias, en una lectura RFID o en una variante se ordena igual
 * que las demás. `useSizes` trae solo las activas y es para selectores y filtros.
 *
 * Limitación conocida: el orden necesita el catálogo cargado. Mientras carga, o si
 * falla, todas las tallas empatan y queda el orden de llegada; por eso las vistas
 * donde ese orden sería engañoso esperan a `useSizeOrderCatalog`
 * (`sizeCatalogGateState`, `SizeCatalogGateNotice`).
 */

/** Una talla por su id de catálogo (`number`) o por su nombre (`string`). */
export type SizeRef = number | string | null | undefined;

type CatalogSize = Pick<Size, "id" | "nombre">;

/** Rango de lo que no está en el catálogo: va al final, en el orden en que llegó. */
const UNKNOWN_RANK = Number.MAX_SAFE_INTEGER;

/** El backend compara nombres sin espacios y en mayúsculas (`talla_sort_key`). */
const normalizeName = (nombre: string) => nombre.trim().toUpperCase();

/**
 * Posición de una talla en el catálogo. Una talla nula, vacía o que no está en el
 * catálogo (`"N/A"`) da el mismo rango, el último, así que un `sort`
 * (estable) la deja al final en su orden de entrada. Sin catálogo (`[]`, aún no
 * carga o falló) todo empata y se conserva el orden de entrada.
 */
export function sizeRankOf(catalog: readonly CatalogSize[]): (size: SizeRef) => number {
  const byId = new Map<number, number>();
  const byName = new Map<string, number>();
  catalog.forEach((size, position) => {
    byId.set(size.id, position);
    const name = normalizeName(size.nombre ?? "");
    if (name && !byName.has(name)) byName.set(name, position);
  });
  return (size) => {
    if (typeof size === "number") return byId.get(size) ?? UNKNOWN_RANK;
    if (typeof size === "string") return byName.get(normalizeName(size)) ?? UNKNOWN_RANK;
    return UNKNOWN_RANK;
  };
}

/** Copia de `items` en el orden del catálogo de tallas (estable; ver `sizeRankOf`). */
export function sortBySizeOrder<T>(
  items: readonly T[],
  catalog: readonly CatalogSize[],
  sizeOf: (item: T) => SizeRef,
): T[] {
  const rank = sizeRankOf(catalog);
  return [...items].sort((a, b) => rank(sizeOf(a)) - rank(sizeOf(b)));
}

/**
 * Comparador por el orden del catálogo de tallas (ver `sizeRankOf`), para un
 * `sort` con criterios propios (desempates) o el `sortingFn` de una columna
 * "Talla" (`sizeSortingFn`).
 */
export function compareBySizeOrder(catalog: readonly CatalogSize[]): (a: SizeRef, b: SizeRef) => number {
  const rank = sizeRankOf(catalog);
  return (a, b) => rank(a) - rank(b);
}
