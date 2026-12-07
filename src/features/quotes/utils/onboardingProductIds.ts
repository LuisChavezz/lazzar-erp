/**
 * Ids de producto para `producto_ids` del onboarding de cotización (EC-1044).
 *
 * - Ordenados y sin repetir: la lista forma parte de la llave de caché, así que
 *   `[3, 1, 3]` y `[1, 3]` deben dar la MISMA llave.
 * - Solo enteros positivos: el backend responde 400 a cualquier otro token.
 * - Nunca se manda vacía: `producto_ids=` vacío cuenta como ausente y, sin
 *   tope, el backend regresaría el catálogo completo. Quien llama decide no
 *   pedir nada cuando el resultado es `[]`.
 */
export const normalizeOnboardingProductIds = (
  ids: Iterable<number | null | undefined>,
): number[] => {
  const unique = new Set<number>();
  for (const id of ids) {
    if (typeof id === "number" && Number.isInteger(id) && id > 0) unique.add(id);
  }
  return [...unique].sort((a, b) => a - b);
};

/** Tope de ids por petición del backend (`TOPE_IDS_SELECTOR`): más es 400. */
export const ONBOARDING_PRODUCT_IDS_PER_REQUEST = 500;

/** Parte `ids` en tramos que el backend acepta en una sola petición. */
export const chunkOnboardingProductIds = (
  ids: readonly number[],
  size = ONBOARDING_PRODUCT_IDS_PER_REQUEST,
): number[][] => {
  const chunks: number[][] = [];
  for (let start = 0; start < ids.length; start += size) {
    chunks.push(ids.slice(start, start + size));
  }
  return chunks;
};
