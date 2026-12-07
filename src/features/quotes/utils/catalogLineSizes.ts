import { getVariantSizes, type VariantSizeSource } from "./variantSizes";

/**
 * Tallas que se ofrecen al editar las tallas de una partida de CATÁLOGO
 * (EC-1045). Las muestras tienen su propia regla (`muestraCategorySizes`).
 *
 * 1. Producto cargado con variantes para el color de la partida: esas tallas.
 * 2. Producto cargado SIN variantes para esa partida (`variantes: []`: legado sin
 *    variantes o inactivo sin variantes activas; o variantes de otros colores):
 *    SOLO las tallas que ya lleva la partida, con un aviso. Nunca el catálogo
 *    global de tallas: el backend no encontraría variante para una talla nueva.
 * 3. Producto no cargado (ya no existe para esta empresa): como antes, las
 *    `availableSizes` guardadas en la partida o, sin ellas, el catálogo global.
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

export const resolveCatalogLineSizes = <S extends { id: number; nombre: string }>(
  item: CatalogLineSizesItem,
  product: CatalogLineSizesProduct | undefined,
  globalSizes: readonly S[],
): CatalogLineSizes<S> => {
  if (product) {
    const variantes = product.variantes ?? [];
    const variantSizes = getVariantSizes(variantes, item.colorId ?? null);
    if (variantSizes.length > 0) {
      return { sizes: variantSizes as unknown as S[], notice: null };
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
    return { sizes: item.availableSizes as unknown as S[], notice: null };
  }
  return { sizes: [...globalSizes], notice: null };
};
