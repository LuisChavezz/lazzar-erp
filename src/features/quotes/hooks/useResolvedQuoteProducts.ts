import { useState } from "react";
import type { QuoteOnboardingProduct } from "../interfaces/quote.interface";
import { addResolvedProducts, mergeResolvedProducts } from "../utils/resolvedQuoteProducts";
import { useQuoteOnboardingProductsByIds } from "./useQuoteOnboardingData";

const NO_PICKED: ReadonlyMap<number, QuoteOnboardingProduct> = new Map();

/**
 * Productos por id de un formulario de cotización o pedido (EC-1045): los de
 * sus partidas guardadas (`lineProductIds`, pedidos con `producto_ids`) más
 * los que el usuario elige en el buscador (`registerProducts`). Alimenta todo lo
 * que antes leía `busqueda.productos` como catálogo: categoría (matriz),
 * color obligatorio, códigos de la partida, tallas y validación.
 *
 * `lineProductIds`:
 * - `undefined` mientras el documento no llega: `isLoading` sigue en `true`;
 * - `[]` en un alta o un documento sin partidas de catálogo: no hay petición.
 */
export function useResolvedQuoteProducts(lineProductIds: readonly number[] | undefined) {
  const byIds = useQuoteOnboardingProductsByIds(lineProductIds);
  const [picked, setPicked] = useState(NO_PICKED);

  const loaded = byIds.data;
  // Solo los pedidos por id: con esto se HIDRATA el formulario, así que no
  // cambia cuando el usuario elige productos en el buscador.
  const loadedProductsById: ReadonlyMap<number, QuoteOnboardingProduct> | undefined = loaded
    ? mergeResolvedProducts(loaded, [])
    : undefined;
  const productsById = mergeResolvedProducts(loaded ?? [], picked.values());

  const registerProducts = (products: readonly QuoteOnboardingProduct[]) =>
    setPicked((prev) => addResolvedProducts(prev, products));

  return {
    loadedProductsById,
    productsById: productsById as ReadonlyMap<number, QuoteOnboardingProduct>,
    products: [...productsById.values()],
    registerProducts,
    isLoading: byIds.isLoading,
    isFetching: byIds.isFetching,
    isInitialError: byIds.isInitialError,
    refetch: byIds.refetch,
  };
}
