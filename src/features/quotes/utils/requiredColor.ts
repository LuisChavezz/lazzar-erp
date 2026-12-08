/**
 * Color obligatorio en partidas de catálogo cuyo producto tiene variantes (EC-641).
 *
 * El backend (`exigir_color_si_hay_variantes`, nucleo-erp #731) rechaza con
 * `400 {"color": "Elige el color de: A, B."}` enviar a revisión, autorizar,
 * aceptar cambios y editar en mesa de control cuando una línea con `producto`,
 * sin `color` y que no es muestra apunta a un producto con al menos una
 * variante (activa o no). El mensaje solo trae NOMBRES de producto, sin índice
 * de partida, así que las partidas culpables se calculan aquí con la misma
 * regla, nunca leyendo los nombres del mensaje.
 *
 * Los productos llegan del mapa de productos resueltos (`useResolvedQuoteProducts`,
 * EC-1045): los de las partidas guardadas, pedidos por id —inactivos y sin
 * variantes activas incluidos—, más los elegidos en el buscador. Cada uno trae
 * SOLO sus variantes activas. Tres estados de una partida sin color:
 *
 * - `assignable`: el producto se cargó con variantes; el color es obligatorio y
 *   se puede elegir entre ellas.
 * - `no-variants`: el producto se cargó con `variantes: []`. Puede no tener
 *   variantes (y el backend la acepta sin color) o tenerlas todas inactivas: no
 *   se marca ni se bloquea por eso. Solo un 400 real la señala, con el aviso de
 *   que no tiene variantes activas.
 * - `unknown`: el producto no se cargó (la petición falló, o ya no existe para
 *   esta empresa). No se sabe nada de sus variantes: tampoco se bloquea, y tras
 *   un 400 real NUNCA se dice que no tenga variantes activas.
 */
import type { Color } from "../../colors/interfaces/color.interface";
import { getVariantSizes } from "./variantSizes";

interface VariantLike {
  color: Color;
  talla: { id: number; nombre: string };
}

export interface RequiredColorProduct {
  id?: number;
  variantes?: readonly VariantLike[];
}

export interface RequiredColorItem {
  tipo?: "catalogo" | "muestra";
  productoId?: number | null;
  colorId?: number | null;
  tallas?: readonly { tallaId: number; nombre: string }[];
}

export type MissingColorState = "assignable" | "no-variants" | "unknown";

/** Productos resueltos indexados por id, para no recorrerlos por cada partida. */
export type RequiredColorProductsById = ReadonlyMap<number, RequiredColorProduct>;

/**
 * Genérico para conservar el tipo del producto: la tabla de partidas lee de este
 * mismo mapa los códigos del producto (`findLineProduct`, EC-1058).
 */
export const buildProductByIdMap = <P extends RequiredColorProduct>(
  products: readonly P[],
): ReadonlyMap<number, P> => {
  const map = new Map<number, P>();
  for (const product of products) {
    if (product.id != null) map.set(product.id, product);
  }
  return map;
};

export interface MissingColorLine {
  index: number;
  state: MissingColorState;
}

/** Mensaje de la partida que puede recibir un color del catálogo. */
export const MISSING_COLOR_MESSAGE = "Elige un color para esta partida";

/**
 * Mensaje de una partida `no-variants` tras un 400 `color` REAL: su producto
 * SÍ se cargó y llegó sin variantes activas. "Puede" a propósito: el backend
 * cuenta también variantes INACTIVAS, que el onboarding no trae, así que no se
 * sabe si esta partida es de las que falló. Se arregla fuera de esta pantalla.
 */
export const NO_ACTIVE_VARIANTS_COLOR_MESSAGE =
  "Puede requerir un color que no se puede asignar aquí: el producto no tiene variantes activas en el catálogo. Activa una variante del producto en Catálogo y vuelve a intentar.";

/**
 * Mensaje de una partida `unknown` tras un 400 `color` REAL: su producto no se
 * pudo cargar (la petición falló o el producto ya no existe para esta empresa).
 * No se afirma nada de sus variantes: no se saben (EC-1045).
 */
export const UNLOADED_PRODUCT_COLOR_MESSAGE =
  "Puede requerir un color, pero no se pudo cargar el producto de esta partida para asignarlo aquí. Recarga la página y vuelve a intentar.";

/**
 * Partidas de catálogo sin color. Una muestra (`tipo: "muestra"`) nunca cuenta:
 * es el `producto_nombre_externo` no vacío que el backend también excluye.
 */
export const getMissingColorLines = (
  items: readonly RequiredColorItem[],
  productsById: RequiredColorProductsById,
): MissingColorLine[] =>
  items.flatMap((item, index) => {
    if (item.tipo === "muestra") return [];
    if (!item.productoId || item.productoId < 1) return [];
    if (item.colorId && item.colorId > 0) return [];
    const product = productsById.get(item.productoId);
    const state: MissingColorState = !product
      ? "unknown"
      : product.variantes?.length
        ? "assignable"
        : "no-variants";
    return [{ index, state }];
  });

/** Estado de UNA partida, o `null` si no le falta color. */
export const getMissingColorState = (
  item: RequiredColorItem | undefined,
  productsById: RequiredColorProductsById,
): MissingColorState | null =>
  item ? (getMissingColorLines([item], productsById)[0]?.state ?? null) : null;

export interface ColorChoice {
  color: Color;
  /** Tallas de la variante con ese color, en el orden del catálogo. */
  sizes: { id: number; nombre: string }[];
  /** Tallas que ya lleva la partida y este color no tiene. Vacío ⇒ elegible. */
  missingSizes: string[];
}

/**
 * Colores que se pueden asignar a una partida sin color.
 *
 * Una variante es producto + color + talla, y el backend resuelve la variante
 * de cada talla de la línea con el color elegido. Un color que no cubre todas
 * las tallas ya capturadas dejaría esas tallas sin variante (sin SKU ni stock),
 * justo lo que #731 quiere evitar. Esos colores se devuelven con
 * `missingSizes` para mostrarlos deshabilitados con el motivo, en vez de
 * descartar tallas en silencio.
 */
export const getAssignableColors = (
  item: RequiredColorItem,
  productsById: RequiredColorProductsById,
): ColorChoice[] => {
  if (!item.productoId) return [];
  const variantes = productsById.get(item.productoId)?.variantes ?? [];
  const colors = new Map<number, Color>();
  for (const variant of variantes) {
    if (!colors.has(variant.color.id)) colors.set(variant.color.id, variant.color);
  }
  const lineSizes = item.tallas ?? [];
  return [...colors.values()].map((color) => {
    const sizes = getVariantSizes(variantes, color.id);
    const available = new Set(sizes.map((size) => size.id));
    const missing = lineSizes
      .filter((size) => !available.has(size.tallaId))
      .map((size) => size.nombre);
    return { color, sizes, missingSizes: [...new Set(missing)] };
  });
};

/**
 * Errores por partida para un 400 `color` real: las que se pueden arreglar con
 * "Asignar color" y, con el aviso de arriba, las `unknown`. Nunca lee los
 * nombres de producto del mensaje.
 */
export const getServerColorIssues = (
  items: readonly RequiredColorItem[],
  productsById: RequiredColorProductsById,
): { path: string; message: string }[] =>
  getMissingColorLines(items, productsById).map((line) => ({
    path: `items.${line.index}.colorId`,
    message:
      line.state === "assignable"
        ? MISSING_COLOR_MESSAGE
        : line.state === "no-variants"
          ? NO_ACTIVE_VARIANTS_COLOR_MESSAGE
          : UNLOADED_PRODUCT_COLOR_MESSAGE,
  }));
