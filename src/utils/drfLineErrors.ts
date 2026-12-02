import { firstDrfMessage } from "./firstDrfMessage";
import { isWholeArrayDrfError } from "./isWholeArrayDrfError";

/** El error de UNA línea, con su posición (base 0) en el arreglo enviado. */
export interface DrfLineError {
  index: number;
  /** Objeto de errores de campo (`{cantidad: ["..."]}`), string o lista de strings. */
  error: unknown;
}

export interface DrfLineErrors {
  /** Líneas con error, en orden de posición. Las válidas no aparecen. */
  lines: DrfLineError[];
  /** Mensajes del arreglo completo, no de una línea ("al menos un renglón…"). */
  listMessages: string[];
}

/** Clave de posición de un dict de errores por línea (`"1"`). */
const INDEX_KEY = /^\d+$/;

/** ¿El error de una línea trae algo? `{}`, `null` y `""` son líneas válidas. */
const hasContent = (error: unknown): boolean => {
  if (error === null || error === undefined) return false;
  if (typeof error === "string") return error.length > 0;
  if (Array.isArray(error)) return error.length > 0;
  if (typeof error === "object") return Object.keys(error).length > 0;
  return false;
};

/** Primer mensaje a cualquier profundidad, tal cual (sin prefijo de posición). */
const deepFirstMessage = (value: unknown): string | undefined => {
  const flat = firstDrfMessage(value);
  if (flat) return flat;
  if (!value || typeof value !== "object") return undefined;
  for (const entry of Array.isArray(value) ? value : Object.values(value)) {
    const message = deepFirstMessage(entry);
    if (message) return message;
  }
  return undefined;
};

/** Todos los strings no vacíos de un `string | string[]`. */
const messagesOf = (value: unknown): string[] =>
  (Array.isArray(value) ? value : [value]).filter(
    (entry): entry is string => typeof entry === "string" && entry.length > 0,
  );

/**
 * Lee el valor de error de un campo de LÍNEAS (`detalle`, `detalles`,
 * `picking_detalle`…) en cualquiera de sus formas y lo deja como una lista de
 * líneas con su posición más los mensajes del arreglo entero:
 *
 * - DRF 3.18 (`LIST_SERIALIZER_ERRORS_AS_DICT`): dict con SOLO las líneas que
 *   fallaron, por posición en texto: `{"1": {"cantidad": ["..."]}}`.
 * - DRF anterior: lista alineada por posición, `[{}, {"cantidad": ["..."]}]`.
 * - Error del arreglo entero: `{"non_field_errors": ["..."]}` (vacío, mínimo,
 *   máximo, no es lista), una lista solo de strings (`["..."]`, ver
 *   `isWholeArrayDrfError`) o un string suelto de una validación del servicio.
 *
 * El error de cada línea se entrega tal cual llegó (objeto de campos, string o
 * lista): cada parser decide cómo pintarlo. Un dict anidado dentro de una línea
 * (`cajas[i].contenido`) también queda tal cual; para leerlo se vuelve a pasar
 * por aquí.
 */
export function readDrfLineErrors(value: unknown): DrfLineErrors {
  const result: DrfLineErrors = { lines: [], listMessages: [] };

  if (typeof value === "string") {
    if (value.length > 0) result.listMessages.push(value);
    return result;
  }

  if (Array.isArray(value)) {
    if (isWholeArrayDrfError(value)) {
      result.listMessages.push(...messagesOf(value));
      return result;
    }
    value.forEach((error, index) => {
      if (hasContent(error)) result.lines.push({ index, error });
    });
    return result;
  }

  if (value && typeof value === "object") {
    Object.entries(value as Record<string, unknown>).forEach(([key, error]) => {
      if (key === "non_field_errors") {
        result.listMessages.push(...messagesOf(error));
        return;
      }
      if (INDEX_KEY.test(key) && hasContent(error)) {
        result.lines.push({ index: Number(key), error });
      }
    });
    result.lines.sort((a, b) => a.index - b.index);
  }

  return result;
}

/**
 * Mensajes de un campo de líneas para un banner o un toast, sin atribuirlos a
 * una fila: un mensaje plano (`"..."` o `["...", ...]`) da solo su primer
 * mensaje, igual que `firstDrfMessage`; un error por posición (dict o lista)
 * da los del arreglo entero y luego el primer mensaje de CADA línea que falló,
 * en orden de posición. Vacío si no trae ninguno.
 */
export function drfLineMessages(value: unknown): string[] {
  // Solo un mensaje plano de verdad (string o lista SOLO de strings) sale como
  // antes; una lista que mezcla strings y objetos de línea se lee entera.
  if (typeof value === "string" || (Array.isArray(value) && isWholeArrayDrfError(value))) {
    const flat = firstDrfMessage(value);
    return flat ? [flat] : [];
  }
  const { lines, listMessages } = readDrfLineErrors(value);
  const lineMessages = lines.flatMap(({ error }) => {
    const first = lineFieldMessages(error)[0];
    return first ? [first.message] : [];
  });
  // Sin prefijo de renglón: en picking, packing y despacho la posición en el
  // payload no coincide con la fila que ve el usuario (se omiten las filas sin
  // cantidad, no disponibles o desmarcadas, y packing ni manda sus líneas).
  // Por eso los mensajes repetidos se dicen una sola vez.
  return [...new Set([...listMessages, ...lineMessages])];
}

/**
 * Todos los mensajes de campo del error de UNA línea, en el orden en que
 * llegaron: `{campo: ["msg"]}` da un par por campo con mensaje; un string o
 * lista de strings da un par con `field` `undefined` (error de la línea, no de
 * un campo). `non_field_errors` también sale sin campo.
 */
export function lineFieldMessages(error: unknown): { field?: string; message: string }[] {
  const flat = firstDrfMessage(error);
  if (flat) return [{ message: flat }];
  if (!error || typeof error !== "object" || Array.isArray(error)) return [];
  return Object.entries(error as Record<string, unknown>).flatMap(([field, value]) => {
    // Un campo anidado (`tallas: {"0": {...}}`) también trae su mensaje, sin
    // "Renglón N:": esa posición es la del elemento anidado, no la de la línea.
    const message = deepFirstMessage(value);
    if (!message) return [];
    return [{ field: field === "non_field_errors" ? undefined : field, message }];
  });
}
