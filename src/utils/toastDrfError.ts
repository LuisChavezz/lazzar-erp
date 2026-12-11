import { isAxiosError } from "axios";
import toast from "react-hot-toast";
import { firstDrfMessage, firstNestedDrfMessage } from "./firstDrfMessage";
import { forbiddenDetailMessage, looksLikeHtml } from "./drfWriteErrors";
import { requestFailureMessage } from "./requestFailureMessage";

/** `detail` de un cuerpo de DRF si es texto legible (no vacío ni HTML). */
const readableDetail = (data: unknown): string | undefined => {
  if (!data || typeof data !== "object" || Array.isArray(data)) return undefined;
  const detail = firstDrfMessage((data as Record<string, unknown>).detail);
  return detail && detail.trim() && !looksLikeHtml(detail) ? detail : undefined;
};

/**
 * Texto del toast de error de una mutación cuyo rechazo es un cuerpo de DRF.
 * Siempre un string (EC-898):
 *
 * - **400:** el primer mensaje del cuerpo, también anidado por renglón
 *   (`firstNestedDrfMessage`).
 * - **403:** su motivo (`forbiddenDetailMessage`: `detail`, luego
 *   `non_field_errors`), p. ej. el permiso que falta al confirmar una OC.
 * - **404 y 409:** su `detail` ("Orden de compra no encontrada.").
 * - **Sin respuesta legible** (red, timeout, 5xx sin JSON ni texto legible):
 *   el texto en español de `requestFailureMessage`, nunca "Network Error" ni
 *   una página HTML (EC-1087).
 * - Cualquier otro caso, o un cuerpo sin mensaje legible: el `fallback`.
 */
export function drfToastMessage(error: unknown, fallback: string): string {
  if (!isAxiosError(error)) return fallback;
  const unreadable = requestFailureMessage(error);
  if (unreadable) return unreadable;
  const status = error.response?.status;
  const data: unknown = error.response?.data;
  if (status === 400) return firstNestedDrfMessage(data) ?? fallback;
  if (status === 403) return forbiddenDetailMessage(error) ?? fallback;
  if (status === 404 || status === 409) return readableDetail(data) ?? fallback;
  return fallback;
}

/** Toast de error de una mutación con el texto de `drfToastMessage`. */
export function toastDrfError(error: unknown, fallback: string): void {
  toast.error(drfToastMessage(error, fallback));
}
