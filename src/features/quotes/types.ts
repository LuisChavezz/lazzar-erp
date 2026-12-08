/**
 * src/features/quotes/types.ts
 * Tipos compartidos y constantes usadas por el flujo de cotización y el
 * diálogo de agregar productos. Centralizar tipos evita imports cíclicos
 * y facilita la composición de hooks y vistas.
 */
import type { Product } from "../products/interfaces/product.interface";
import type { Size } from "../sizes/interfaces/size.interface";
import {
  CUSTOM_EMBROIDERY_POSITION_CODE,
  CUSTOM_EMBROIDERY_POSITION_NAME,
} from "./constants/embroideryPositions";
import type { QuoteOnboardingDataVariantProduct } from "./interfaces/quote.interface";
import type { QuoteFormValues } from "./schemas/quote.schema";
import type { MatrizCompatibilidad } from "./utils/processCompatibility";

/**
 * `QuoteItem` — alias al tipo generado por el schema `quote.schema`.
 */
export type QuoteItem = NonNullable<QuoteFormValues["items"]>[number];

/**
 * Pasos del diálogo de agregar producto.
 */
export type Step =
  | "select"
  | "describe"
  | "embroidery"
  | "reflective"
  | "colors"
  | "sizes";

/**
 * Variante de captura del diálogo.
 * - `catalogo`: selección contra el catálogo (flujo original, sin cambios).
 * - `muestra`: descripción libre + precio, sin selector ni colores.
 */
export type AddProductVariant = "catalogo" | "muestra";

/**
 * Clave sintética de la fila de MUESTRA dentro de los mapas indexados del
 * diálogo (`sizesPerProduct`, `sizeQuantitiesPerProduct`, `sizeErrors`,
 * `openProductId`). Es negativa para no poder colisionar con un `producto.id`
 * real, y vive EXCLUSIVAMENTE en el estado del diálogo: nunca se copia a un
 * `QuoteItem` ni al payload.
 */
export const MUESTRA_ROW_ID = -1;

/**
 * Borrador de una partida de muestra dentro del diálogo. Su `id` negativo es la
 * clave de los mapas indexados; NO es un `productoId` y nunca sale del diálogo:
 * al ensamblar el `QuoteItem` se corta y la partida queda con `productoId: null`.
 */
export interface MuestraDraft {
  id: number;
  descripcion: string;
  precio: number;
  /**
   * Id de la categoría de producto de ESTA muestra. `0` = sin seleccionar (el
   * `<select>` no tiene valor vacío numérico), igual que en el alta rápida de
   * producto. Nombre del API a propósito: viaja tal cual al item y al payload.
   */
  categoria_producto: number;
}

/** Borrador vacío de muestra: única fuente de sus valores iniciales. */
export const createMuestraDraft = (id: number): MuestraDraft => ({
  id,
  descripcion: "",
  precio: 0,
  categoria_producto: 0,
});

/**
 * Producto del catálogo con sus variantes disponibles (tal como lo retorna el onboarding).
 */
export type ProductWithColors = Partial<Product> & { variantes: QuoteOnboardingDataVariantProduct[] };

/**
 * Fila simplificada del catálogo usada en las vistas de selección.
 */
export interface CatalogRow {
  id: number;
  productoId: number;
  nombre: string;
  descripcion: string;
  /** `codigo` del producto (desarrollo), recortado; `""` si no tiene (catálogo oficial, muestras). */
  codigo: string;
  /**
   * `cod_proscai` del producto (catálogo oficial: `B00066`); `""` si no tiene.
   * Distingue los productos homónimos del catálogo oficial (EC-1054). Se
   * muestra junto a `codigo` con `ProductNameWithCodes` (EC-1056).
   */
  codProscai: string;
  unidad: string;
  precio: number;
  isActive: boolean;
}

/**
 * Campos booleanos editables dentro de cada especificación de bordado.
 */
export type EmbroiderySpecBooleanField =
  | "nuevoPonchado"
  | "serigrafia"
  | "sublimado"
  | "dtf"
  | "revelado";

/**
 * Representación editable de una especificación de bordado en el formulario.
 */
export interface EmbroiderySpecForm {
  id: string;
  posicionCodigo: string;
  posicionPersonalizada: string;
  ancho: string;
  alto: string;
  colorHilo: string;
  pantones: string;
  imagen: string;
  nuevoPonchado: boolean;
  serigrafia: boolean;
  sublimado: boolean;
  dtf: boolean;
  revelado: boolean;
}

/**
 * Errores por campo para cada especificación de bordado.
 */
export interface EmbroiderySpecFieldErrors {
  posicion?: string;
  posicionPersonalizada?: string;
  ancho?: string;
  alto?: string;
  color?: string;
  imagen?: string;
}

export type EmbroiderySpecErrorsById = Record<string, EmbroiderySpecFieldErrors>;

/**
 * Props que recibe el hook contenedor `useAddProductDialogState`.
 */
export interface AddProductDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAddItem?: (item: QuoteItem) => void;
  onAddItems?: (items: QuoteItem[]) => void;
  onUpdateItem?: (item: QuoteItem) => void;
  initialItem?: QuoteItem | null;
  startStep?: Step;
  /** Variante de captura. Por defecto `catalogo` (flujo original). */
  variant?: AddProductVariant;
  sizes: Size[];
  /**
   * Productos resueltos del formulario (`useResolvedQuoteProducts`, EC-1045):
   * los de sus partidas y los ya elegidos. NO es el catálogo: el selector busca
   * en el servidor. De aquí sale el producto de la partida en edición.
   */
  resolvedProducts: ProductWithColors[];
  /**
   * Recibe los productos completos de lo elegido al confirmar, para que el
   * formulario los sume a sus productos resueltos (categoría, color, códigos).
   */
  onProductsPicked?: (products: ProductWithColors[]) => void;
  /**
   * Empresa bajo la que se guarda el documento. La variante muestra ofrece solo
   * las categorías de producto de esa empresa. Sin ella no se filtra.
   */
  companyId?: number;
  /**
   * Matriz prenda/proceso del onboarding (CO-04 / CO-05): el diálogo ofrece lo
   * que admiten todas las categorías seleccionadas. Sin ella no se restringe.
   */
  matrizCompatibilidad?: MatrizCompatibilidad;
  /**
   * Posición 1-based que tendrá en la cotización la PRIMERA partida que arme el
   * diálogo (`Partida N` del mensaje del tope de reflejante «Del inventario»,
   * igual que el backend): la de la partida editada, o el total actual + 1 al
   * agregar, porque las nuevas van al final y en el orden de la selección.
   */
  firstPartidaNumber: number;
  /**
   * Código ISO de la moneda elegida en la cotización: los precios de los pasos
   * se muestran en ella (EC-606). `null` sin moneda elegida: sin símbolo.
   */
  monedaCodigo: string | null;
}

/**
 * Etiquetas legibles para cada paso (usadas por la barra de progreso).
 */
export const STEP_LABELS: Record<Step, string> = {
  select: "Selección de Productos",
  describe: "Descripción del Producto",
  embroidery: "Configuración de Bordado",
  reflective: "Configuración de Reflejante",
  colors: "Selección de Color",
  sizes: "Seleccionar Tallas",
};

/**
 * Opciones de posiciones para bordado (código + nombre legible).
 */
export const POSITION_OPTIONS: { codigo: string; nombre: string }[] = [
  { codigo: "A", nombre: "Frente Izquierdo" },
  { codigo: "B", nombre: "Frente Derecho" },
  { codigo: "C", nombre: "Manga Derecha" },
  { codigo: "D", nombre: "Manga Izquierda" },
  { codigo: "E", nombre: "Frente Centro" },
  { codigo: "F", nombre: "Espalda Alta" },
  { codigo: "G", nombre: "Espalda Media" },
  { codigo: "H", nombre: "Espalda Baja" },
  { codigo: "I", nombre: "Sobre la bolsa del pantalon izquierda" },
  { codigo: "J", nombre: "Sobre la bolsa del pantalon Derecha" },
  { codigo: "K", nombre: "Pierna Izquierda" },
  { codigo: "L", nombre: "Pierna Derecha" },
  { codigo: CUSTOM_EMBROIDERY_POSITION_CODE, nombre: CUSTOM_EMBROIDERY_POSITION_NAME },
];

/**
 * Opciones de colores de hilo (códigos representativos).
 */
export const THREAD_COLOR_OPTIONS: string[] = ["1002", "1004", "1174", "1256", "1176"];
