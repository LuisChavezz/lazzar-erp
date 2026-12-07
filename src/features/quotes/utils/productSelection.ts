import { isAxiosError } from "axios";
import { isClientError } from "@/src/utils/drfWriteErrors";
import { firstRejectionMessage } from "@/src/utils/firstDrfMessage";
import type { QuoteOnboardingProduct } from "../interfaces/quote.interface";
import type { CatalogRow, QuoteItem } from "../types";

/**
 * Producto elegido en el selector (EC-1045): la fila que se pinta y el producto
 * COMPLETO (variantes y categoría) con el que se arma la partida. `product` es
 * `undefined` solo en una partida en edición cuyo producto no se cargó.
 */
export interface SelectedCatalogProduct {
  row: CatalogRow;
  product?: QuoteOnboardingProduct;
}

/** Fila del selector a partir de un producto del onboarding. */
export const productToCatalogRow = (product: QuoteOnboardingProduct): CatalogRow | null => {
  if (!product.id) return null;
  const precio = Number(product.precio_base);
  return {
    id: product.id,
    productoId: product.id,
    nombre: product.nombre ?? "",
    descripcion: product.descripcion ?? "",
    codigo: product.codigo?.trim() ?? "",
    codProscai: product.cod_proscai?.trim() ?? "",
    unidad: "PZA",
    precio: Number.isFinite(precio) ? precio : 0,
    isActive: product.activo ?? true,
  };
};

/**
 * Selección inicial: la partida en edición, con su producto resuelto si se
 * cargó o, si no, una fila armada con lo que la partida ya trae.
 */
export const buildInitialSelection = (
  item: QuoteItem | null | undefined,
  productsById: ReadonlyMap<number, QuoteOnboardingProduct>,
): ReadonlyMap<number, SelectedCatalogProduct> => {
  const productoId = item?.productoId;
  if (!item || !productoId) return new Map();
  const product = productsById.get(productoId);
  const row = (product ? productToCatalogRow(product) : null) ?? {
    id: productoId,
    productoId,
    nombre: item.descripcion ?? "",
    descripcion: item.descripcion ?? "",
    codigo: "",
    codProscai: "",
    unidad: item.unidad ?? "PZA",
    precio: Number(item.precio) || 0,
    isActive: true,
  };
  return new Map([[productoId, { row, product }]]);
};

/**
 * La selección con su producto resuelto AL RENDER: una entrada sin producto (la
 * partida en edición, si el diálogo se abrió antes de que llegaran los productos
 * por id) lo toma de `productsById` en cuanto está, con su fila completa
 * (códigos, nombre). Así no se congela lo que había al montar.
 */
export const resolveSelection = (
  selection: ReadonlyMap<number, SelectedCatalogProduct>,
  productsById: ReadonlyMap<number, QuoteOnboardingProduct>,
): SelectedCatalogProduct[] =>
  [...selection.entries()].map(([id, entry]) => {
    if (entry.product) return entry;
    const product = productsById.get(id);
    if (!product) return entry;
    return { row: productToCatalogRow(product) ?? entry.row, product };
  });

/**
 * Resultados de la búsqueda sin los ya elegidos: los elegidos se pintan FIJOS
 * arriba, aunque la búsqueda actual ya no los incluya, para que "Continuar"
 * nunca aplique a una selección que no se ve. Conserva el orden del servidor
 * (nombre e id) e ignora los inactivos.
 */
export const searchResultRows = (
  results: readonly QuoteOnboardingProduct[],
  selectedIds: ReadonlySet<number>,
): CatalogRow[] =>
  results.flatMap((product) => {
    const row = productToCatalogRow(product);
    return row && row.isActive && !selectedIds.has(row.id) ? [row] : [];
  });

/**
 * Texto de una búsqueda que el backend RECHAZÓ (4xx definitivo: p. ej. un byte
 * nulo da `400 {"producto_q": ...}`), con el que "Reintentar" no sirve porque
 * repetiría la misma respuesta. `undefined` si el fallo es pasajero (red, 5xx,
 * 408/429) y reintentar sí puede salir bien. Mismo criterio que
 * `onboardingSearchRejection` de Compras.
 */
export const quoteProductSearchRejection = (error: unknown): string | undefined => {
  if (!isClientError(error)) return undefined;
  const data = isAxiosError(error) ? error.response?.data : undefined;
  return (
    firstRejectionMessage(data, ["producto_q", "producto_limit", "empresa", "detail"]) ??
    "El servidor rechazó la búsqueda."
  );
};
