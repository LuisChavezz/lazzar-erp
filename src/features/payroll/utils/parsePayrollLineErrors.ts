import { AxiosError } from "axios";
import { lineFieldMessages, readDrfLineErrors } from "@/src/utils/drfLineErrors";

/** Campos del renglón con control propio en el formulario: su error se pinta bajo él. */
const RENDERED_LINE_FIELDS = new Set(["tipo", "codigo", "concepto", "monto"]);

/**
 * Nombre legible de los campos que la captura NO muestra (`cantidad` y
 * `unidad` viajan ocultos), para que su error se entienda en el aviso del
 * renglón.
 */
const HIDDEN_LINE_FIELD_LABELS: Record<string, string> = {
  cantidad: "Cantidad",
  unidad: "Unidad",
};

/**
 * Errores por renglón de un 400 sobre `detalles` (alta y edición). DRF 3.18
 * manda solo los renglones que fallaron, por índice (`{"detalles": {"1":
 * {"monto": ["..."]}}}`); la forma anterior, alineada por índice
 * (`[{}, {"monto": ["..."]}]`), se sigue leyendo (ver `readDrfLineErrors`):
 *
 * - Un campo con control propio va a su clave (`detalles.1.monto`).
 * - Cualquier otro (`cantidad`, `unidad`, `non_field_errors` o uno que el
 *   backend agregue) va al aviso del renglón (`detalles.1._form`), que el
 *   formulario pinta debajo de la fila: si no, el toast diría "revisa los
 *   renglones marcados" sin ninguno marcado.
 * - Un error del arreglo completo (`{"detalles": ["..."]}` o
 *   `{"detalles": {"non_field_errors": ["..."]}}`) va a `detalles`.
 *
 * Vacío si el error no es un 400 con `detalles`.
 */
export const parsePayrollLineErrors = (error: unknown): Record<string, string> => {
  if (!(error instanceof AxiosError) || error.response?.status !== 400) {
    return {};
  }
  const data = error.response.data as Record<string, unknown> | undefined;
  const detalles = data && typeof data === "object" ? data.detalles : undefined;
  const { lines, listMessages } = readDrfLineErrors(detalles);

  const result: Record<string, string> = {};
  if (listMessages.length > 0) {
    result.detalles = listMessages[0];
  }
  lines.forEach(({ index, error: lineError }) => {
    const lineMessages: string[] = [];
    lineFieldMessages(lineError).forEach(({ field, message }) => {
      if (field && RENDERED_LINE_FIELDS.has(field)) {
        result[`detalles.${index}.${field}`] = message;
      } else if (!field) {
        lineMessages.push(message);
      } else {
        lineMessages.push(`${HIDDEN_LINE_FIELD_LABELS[field] ?? field}: ${message}`);
      }
    });
    if (lineMessages.length > 0) {
      result[`detalles.${index}._form`] = lineMessages.join(" ");
    }
  });
  return result;
};

/**
 * Texto del toast de un error de alta o edición. Si el backend no trae un
 * mensaje propio (`message === fallback`), dice que revise los renglones solo
 * cuando alguno quedó marcado (`detalles.<i>.*`); si el único error es el de la
 * lista entera (`detalles`), lo muestra a él.
 */
export const payrollWriteToastMessage = (
  message: string,
  fallback: string,
  lineErrors: Record<string, string>,
): string => {
  if (message !== fallback) return message;
  if (Object.keys(lineErrors).some((key) => key.startsWith("detalles."))) {
    return "Revisa los renglones marcados.";
  }
  return lineErrors.detalles ?? message;
};
