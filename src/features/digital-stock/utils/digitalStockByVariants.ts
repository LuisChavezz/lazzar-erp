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

/** Resultado de la consulta por bloques. */
export interface DigitalStockByVariants {
  /** Filas por `variante_id` de los bloques que respondieron. */
  byVariant: Map<number, StockDigitalFila>;
  /** Ids de los bloques que fallaron: su celda es un error, no "sin datos". */
  failedIds: Set<number>;
}

/**
 * Stock digital de `ids` (ya normalizados) en paralelo, un bloque de 200 por
 * petición y siempre con `page_size=200`: sin él el backend devuelve solo 50.
 * Nunca pide con la lista vacía (un `?variantes=` vacío devuelve el catálogo
 * entero). El resultado se indexa por `variante_id`: el backend ordena por SKU,
 * no en el orden pedido, y omite sin error los ids que no son de la empresa.
 *
 * Un bloque que falla no tumba a los demás: sus ids quedan en `failedIds`. Solo
 * si fallan TODOS se rechaza (con el error del primero), para que la consulta
 * quede en error.
 */
export const fetchDigitalStockByVariants = async (
  ids: readonly number[],
  fetchPage: (
    params: Record<string, string | number>,
  ) => Promise<PaginatedListResponse<StockDigitalFila>>,
): Promise<DigitalStockByVariants> => {
  const byVariant = new Map<number, StockDigitalFila>();
  const failedIds = new Set<number>();
  if (ids.length === 0) return { byVariant, failedIds };
  const chunks = chunkVariantIds(ids);
  const settled = await Promise.allSettled(
    chunks.map((chunk) =>
      fetchPage({ variantes: chunk.join(","), page_size: MAX_VARIANTES_POR_PETICION }),
    ),
  );
  const firstFailure = settled.find((result) => result.status === "rejected");
  if (firstFailure && settled.every((result) => result.status === "rejected")) {
    throw firstFailure.reason;
  }
  settled.forEach((result, index) => {
    if (result.status === "rejected") {
      for (const id of chunks[index]) failedIds.add(id);
      return;
    }
    for (const fila of result.value.results) byVariant.set(fila.variante_id, fila);
  });
  return { byVariant, failedIds };
};
