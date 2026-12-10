import type { Size } from "@/src/features/sizes/interfaces/size.interface";
import { sizeRankOf } from "@/src/features/sizes/utils/sizeOrder";
import type { ResurtidoCatalogVariant } from "../interfaces/pre-order.interface";

/**
 * Variantes de una prenda del buscador de resurtido para la cuadrícula: tallas de
 * chica a grande por el orden del catálogo de tallas (`sizeRankOf`; el buscador
 * no las entrega en orden de talla) y, en la misma talla, por color. Copia: no
 * modifica el arreglo recibido.
 */
export function sortResurtidoVariants(
  variantes: readonly ResurtidoCatalogVariant[],
  sizes: readonly Pick<Size, "id" | "nombre">[],
): ResurtidoCatalogVariant[] {
  const sizeRank = sizeRankOf(sizes);
  return [...variantes].sort(
    (a, b) => sizeRank(a.talla) - sizeRank(b.talla) || (a.color ?? "").localeCompare(b.color ?? "", "es"),
  );
}
