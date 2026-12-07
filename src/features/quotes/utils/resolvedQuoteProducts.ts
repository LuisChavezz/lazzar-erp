/**
 * Mapa de productos resueltos de un formulario de cotización o pedido
 * (EC-1045): la única fuente por id de los productos de sus partidas.
 *
 * Junta dos orígenes, sin el catálogo completo:
 * - `loaded`: los productos de las partidas ya guardadas, pedidos por id
 *   (`producto_ids`), inactivos y sin variantes activas incluidos;
 * - `picked`: los elegidos en el buscador del diálogo, completos (variantes y
 *   categoría). Ganan sobre `loaded`: son la lectura más reciente.
 *
 * Un id ausente del mapa es un producto NO cargado (no existe para esta
 * empresa): no es lo mismo que uno cargado con `variantes: []`.
 */
export interface ResolvableProduct {
  id?: number;
}

export const mergeResolvedProducts = <P extends ResolvableProduct>(
  loaded: Iterable<P>,
  picked: Iterable<P>,
): Map<number, P> => {
  const map = new Map<number, P>();
  for (const product of loaded) {
    if (product.id != null) map.set(product.id, product);
  }
  for (const product of picked) {
    if (product.id != null) map.set(product.id, product);
  }
  return map;
};

/**
 * `prev` más `products`. Devuelve el MISMO mapa si no hay nada que agregar o
 * cambiar, para no provocar un render de más.
 */
export const addResolvedProducts = <P extends ResolvableProduct>(
  prev: ReadonlyMap<number, P>,
  products: Iterable<P>,
): ReadonlyMap<number, P> => {
  let next: Map<number, P> | null = null;
  for (const product of products) {
    if (product.id == null || prev.get(product.id) === product) continue;
    next ??= new Map(prev);
    next.set(product.id, product);
  }
  return next ?? prev;
};

/**
 * Ids de producto de las partidas de catálogo de un documento guardado, para
 * `producto_ids`. Las muestras (`producto: null`) no apuntan al catálogo.
 */
export const lineProductIds = (
  lines: readonly { producto?: number | null }[] | undefined,
): number[] | undefined =>
  lines === undefined
    ? undefined
    : lines.flatMap((line) =>
        typeof line.producto === "number" && line.producto > 0 ? [line.producto] : [],
      );
