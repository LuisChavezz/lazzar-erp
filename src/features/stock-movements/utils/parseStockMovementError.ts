import { firstDrfMessage } from "@/src/utils/firstDrfMessage";
import { lineFieldMessages, readDrfLineErrors } from "@/src/utils/drfLineErrors";
import type { StockMovementFormValues } from "../schemas/stock-movement.schema";

export type StockMovementFormField = keyof StockMovementFormValues;
export type StockMovementFieldErrors = Partial<Record<StockMovementFormField, string>>;

export interface ParsedStockMovementError {
  /** Mensaje por campo del formulario (no por campo del payload). */
  fieldErrors: StockMovementFieldErrors;
  /** Mensajes para el toast, sin repetir; vacío si el 400 no trae ninguno. */
  messages: string[];
}

/** El renglón es de una variante o de una muestra: solo se ve uno de los dos. */
const PRODUCT_FIELDS: StockMovementFormField[] = ["producto_variante_id", "sku_muestra"];

/** Subcampo de un renglón de `items` → campo del formulario. */
const ITEM_FIELDS: Partial<Record<string, StockMovementFormField[]>> = {
  cantidad: ["cantidad"],
  ubicacion: ["ubicacion_origen_id"],
  producto_variante: ["producto_variante_id"],
  producto: ["producto_variante_id"],
  sku_muestra: ["sku_muestra"],
  variante_produccion: ["sku_muestra"],
};

/** Llave de la raíz del 400 → campo del formulario (los demás se llaman igual). */
const ROOT_FIELDS: Partial<Record<string, StockMovementFormField>> = {
  ubicacion: "ubicacion_origen_id",
  almacen: "almacen_origen_id",
  cantidad: "cantidad",
  observaciones: "observaciones",
  tipo_movimiento: "tipo_movimiento",
};

/** "Item #1: SKU de muestra no encontrado." → "SKU de muestra no encontrado." */
const withoutItemPrefix = (message: string): string => message.replace(/^Item #\d+:\s*/i, "");

/**
 * Normaliza el 400 de `POST /inventarios/operaciones/{entrada|salida|ajuste}`.
 *
 * - Errores de renglón (nucleo-erp#1601): `{"items": {"0": {"cantidad": ["..."]}}}`,
 *   por índice y solo del renglón que falló (el backend para en el primero). La
 *   llave es la que mandó el cliente (`items`, o su alias `detalle`). El formulario
 *   manda siempre un solo renglón, así que cada subcampo va a su campo:
 *   `ubicacion` a la ubicación (en entrada, salida y ajuste), `producto` y
 *   `producto_variante` a la variante, `sku_muestra` y `variante_produccion` a la
 *   muestra, y un `non_field_errors` a ambos campos del producto.
 * - Error de la lista entera (`["items debe ser una lista no vacía."]`) o un
 *   string suelto de antes (`"Item #1: ..."`): a los campos del producto, como
 *   siempre.
 * - Llaves de la raíz (`almacen`, `ubicacion`, `cantidad`…): a su campo.
 * - `pedido` no es un campo del formulario: solo va al toast (el formulario lo
 *   lee aparte con `parseStockMovementPedidoError`).
 *
 * Todo mensaje va también al toast. Se quita el prefijo "Item #N:".
 */
export function parseStockMovementError(data: unknown): ParsedStockMovementError {
  const fieldErrors: StockMovementFieldErrors = {};
  const messages: string[] = [];
  if (!data || typeof data !== "object" || Array.isArray(data)) return { fieldErrors, messages };

  const mark = (fields: StockMovementFormField[], message: string) => {
    fields.forEach((field) => {
      fieldErrors[field] ??= message;
    });
  };

  Object.entries(data as Record<string, unknown>).forEach(([key, value]) => {
    if (key === "items" || key === "detalle") {
      const { lines, listMessages } = readDrfLineErrors(value);
      listMessages.forEach((raw) => {
        const message = withoutItemPrefix(raw);
        mark(PRODUCT_FIELDS, message);
        messages.push(message);
      });
      lines.forEach(({ error }) => {
        lineFieldMessages(error).forEach(({ field, message: raw }) => {
          const message = withoutItemPrefix(raw);
          // Sin campo (`non_field_errors` o un string de la línea): del producto.
          const fields = field === undefined ? PRODUCT_FIELDS : ITEM_FIELDS[field];
          if (fields) mark(fields, message);
          messages.push(message);
        });
      });
      return;
    }

    const message = firstDrfMessage(value);
    if (!message) return;
    messages.push(message);
    if (key === "pedido") return;
    const field = ROOT_FIELDS[key];
    if (field) mark([field], message);
  });

  return { fieldErrors, messages: [...new Set(messages)] };
}
