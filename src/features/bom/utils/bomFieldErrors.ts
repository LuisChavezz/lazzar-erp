import { isAxiosError } from "axios";
import { lineFieldMessages, readDrfLineErrors } from "@/src/utils/drfLineErrors";

/** Campos de un material con input propio en el alta y en la edición de la BOM. */
const MATERIAL_INPUT_FIELDS = [
  "cantidad",
  "unidad",
  "obligatorio",
  "observaciones",
  "componente_variante",
];

/**
 * Errores por renglón del 400 de `lista-material/` (`POST` del alta y `PATCH` de la edición)
 * (`{"materia_prima_detalle": {"1": {"componente_variante": ["..."]}}}`), con las
 * mismas llaves que la validación del cliente: `materia_prima_detalle.{i}.{campo}`,
 * o `materia_prima_detalle.{i}` si el campo no tiene input (`componente`, donde
 * llega "Material repetido"). El índice es el del arreglo enviado, el orden en
 * pantalla. Vacío si el rechazo no es de un renglón: ese lo dice el toast.
 */
export function bomFieldErrors(error: unknown): Record<string, string> {
  if (!isAxiosError(error) || error.response?.status !== 400) return {};
  const data: unknown = error.response.data;
  if (!data || typeof data !== "object") return {};
  const { lines } = readDrfLineErrors((data as Record<string, unknown>).materia_prima_detalle);
  const fieldErrors: Record<string, string> = {};
  for (const { index, error: lineError } of lines) {
    for (const { field, message } of lineFieldMessages(lineError)) {
      const row = `materia_prima_detalle.${index}`;
      const path = field !== undefined && MATERIAL_INPUT_FIELDS.includes(field) ? `${row}.${field}` : row;
      fieldErrors[path] ??= message;
    }
  }
  return fieldErrors;
}
