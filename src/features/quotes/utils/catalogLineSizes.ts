import { getVariantSizes, type VariantSizeSource } from "./variantSizes";

/**
 * Tallas que se ofrecen al editar las tallas de una partida de CATÁLOGO
 * (EC-1045). Las muestras tienen su propia regla (`muestraCategorySizes`).
 *
 * 1. Producto cargado con variantes para el color de la partida: esas tallas,
 *    más las que la partida ya lleva y ya no tienen variante activa, con un
 *    aviso que las nombra. Sin ellas, guardar el diálogo las borraba en silencio
 *    (`getItemSizes` solo recorre las tallas ofrecidas).
 * 2. Producto cargado SIN variantes para esa partida (`variantes: []`: legado sin
 *    variantes o inactivo sin variantes activas; o variantes de otros colores):
 *    SOLO las tallas que ya lleva la partida, con un aviso. Nunca el catálogo
 *    global de tallas: el backend no encontraría variante para una talla nueva.
 * 3. Producto no cargado (ya no existe para esta empresa): como antes, las
 *    `availableSizes` guardadas en la partida (más las de la partida que no
 *    estén ahí, con el mismo aviso que en 1) o, sin ellas, el catálogo global.
 */
export interface CatalogLineSizesItem {
  colorId?: number | null;
  availableSizes?: readonly { id: number; nombre: string }[];
  tallas?: readonly { tallaId: number; nombre: string }[];
}

export interface CatalogLineSizesProduct {
  variantes?: readonly VariantSizeSource[];
}

export interface CatalogLineSizes<S extends { id: number; nombre: string }> {
  sizes: S[];
  /** Aviso del caso 2; `null` cuando se ofrecen las tallas normales. */
  notice: string | null;
}

export const NO_ACTIVE_VARIANTS_SIZES_NOTICE =
  "Este producto no tiene variantes activas: solo puedes cambiar las cantidades de las tallas que ya lleva la partida.";

export const NO_COLOR_VARIANTS_SIZES_NOTICE =
  "El color de esta partida no tiene variantes activas: solo puedes cambiar las cantidades de las tallas que ya lleva.";

/** Aviso del caso 1: tallas de la partida que se conservan sin variante activa. */
export const lineSizesWithoutVariantNotice = (names: readonly string[]): string => {
  if (names.length === 1) {
    return `La talla ${names[0]} de esta partida ya no tiene variante activa: se conserva y puedes cambiar su cantidad o dejarla en cero.`;
  }
  const list = `${names.slice(0, -1).join(", ")} y ${names[names.length - 1]}`;
  return `Las tallas ${list} de esta partida ya no tienen variante activa: se conservan y puedes cambiar sus cantidades o dejarlas en cero.`;
};

/**
 * `offered` más las tallas que la partida ya lleva y no están ahí, al final y
 * en el orden de la partida, con el aviso que las nombra (`null` si no falta
 * ninguna).
 */
const withLineSizes = <S extends { id: number; nombre: string }>(
  offered: readonly S[],
  item: CatalogLineSizesItem,
): CatalogLineSizes<S> => {
  const offeredIds = new Set(offered.map((size) => size.id));
  const missing = (item.tallas ?? [])
    .filter((talla) => !offeredIds.has(talla.tallaId))
    .map((talla) => ({ id: talla.tallaId, nombre: talla.nombre }) as S);
  return {
    sizes: [...offered, ...missing],
    notice:
      missing.length > 0 ? lineSizesWithoutVariantNotice(missing.map((size) => size.nombre)) : null,
  };
};

export const resolveCatalogLineSizes = <S extends { id: number; nombre: string }>(
  item: CatalogLineSizesItem,
  product: CatalogLineSizesProduct | undefined,
  globalSizes: readonly S[],
): CatalogLineSizes<S> => {
  if (product) {
    const variantes = product.variantes ?? [];
    const variantSizes = getVariantSizes(variantes, item.colorId ?? null);
    if (variantSizes.length > 0) {
      return withLineSizes(variantSizes as unknown as S[], item);
    }
    const lineSizes = (item.tallas ?? []).map(
      (talla) => ({ id: talla.tallaId, nombre: talla.nombre }) as S,
    );
    return {
      sizes: lineSizes,
      notice:
        variantes.length === 0 ? NO_ACTIVE_VARIANTS_SIZES_NOTICE : NO_COLOR_VARIANTS_SIZES_NOTICE,
    };
  }
  if (item.availableSizes && item.availableSizes.length > 0) {
    return withLineSizes(item.availableSizes as unknown as S[], item);
  }
  return { sizes: [...globalSizes], notice: null };
};
