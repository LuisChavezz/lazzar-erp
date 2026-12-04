import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import type { StockDigitalFila } from "../interfaces/digital-stock.interface";

/** Tope de ids por petición de `?variantes=` (y de `page_size`) del backend. */
export const MAX_VARIANTES_POR_PETICION = 200;

/**
 * Ids de variante listos para `?variantes=`: sin `null`/`undefined` ni valores
 * que no sean enteros positivos, sin repetidos y ordenados, para que la llave de
 * la consulta sea la misma sin importar el orden de los renglones.
 */
export const normalizeVariantIds = (ids: readonly (number | null | undefined)[]): number[] =>
  [...new Set(ids.filter((id): id is number => Number.isInteger(id) && (id as number) > 0))].sort(
    (a, b) => a - b,
  );

/** Bloques de hasta 200 ids: el backend responde 400 con más. */
export const chunkVariantIds = (
  ids: readonly number[],
  size: number = MAX_VARIANTES_POR_PETICION,
): number[][] => {
  const chunks: number[][] = [];
  for (let i = 0; i < ids.length; i += size) chunks.push(ids.slice(i, i + size));
  return chunks;
};

/**
 * Stock digital de `ids` (ya normalizados) en paralelo, un bloque de 200 por
 * petición y siempre con `page_size=200`: sin él el backend devuelve solo 50.
 * Nunca pide con la lista vacía (un `?variantes=` vacío devuelve el catálogo
 * entero). El resultado se indexa por `variante_id`: el backend ordena por SKU,
 * no en el orden pedido, y omite sin error los ids que no son de la empresa.
 */
export const fetchDigitalStockByVariants = async (
  ids: readonly number[],
  fetchPage: (
    params: Record<string, string | number>,
  ) => Promise<PaginatedListResponse<StockDigitalFila>>,
): Promise<Map<number, StockDigitalFila>> => {
  const byVariant = new Map<number, StockDigitalFila>();
  if (ids.length === 0) return byVariant;
  const pages = await Promise.all(
    chunkVariantIds(ids).map((chunk) =>
      fetchPage({ variantes: chunk.join(","), page_size: MAX_VARIANTES_POR_PETICION }),
    ),
  );
  for (const page of pages) {
    for (const fila of page.results) byVariant.set(fila.variante_id, fila);
  }
  return byVariant;
};
