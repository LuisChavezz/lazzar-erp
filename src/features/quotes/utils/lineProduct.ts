/**
 * Producto de catálogo de una partida, leído de los productos resueltos del
 * formulario (`useResolvedQuoteProducts`, EC-1045): `QuoteItem` no trae los
 * códigos del producto, así que la tabla de partidas y el diálogo de editar
 * tallas los resuelven aquí por `productoId` (EC-1054, EC-1058).
 *
 * `undefined` en una muestra, en una partida sin producto y cuando el producto
 * no se cargó (ya no existe para esta empresa). Esa partida se queda sin códigos.
 */
export const findLineProduct = <P>(
  item: { tipo?: "catalogo" | "muestra"; productoId?: number | null } | null | undefined,
  productsById: ReadonlyMap<number, P>,
): P | undefined =>
  item?.tipo === "catalogo" && item.productoId != null
    ? productsById.get(item.productoId)
    : undefined;
