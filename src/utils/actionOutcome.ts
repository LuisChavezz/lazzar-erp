import { isAxiosError } from "axios";
import { isRequestTimeoutError } from "./requestTimeout";
import { isNonJsonResponseError } from "./assertJsonResponse";
import { firstNonBlankDrfMessage } from "./firstDrfMessage";
import { looksLikeHtml } from "./drfWriteErrors";
import { readableTextBody } from "./requestFailureMessage";

/** Estatus de una puerta de enlace que cortó la petición (no responde Django). */
const GATEWAY_STATUSES = new Set([502, 503, 504]);

/**
 * ¿La petición se cortó sin una respuesta del backend? Sin respuesta (red
 * caída, CORS por un corte), timeout del cliente o un 502/503/504 de la puerta
 * de enlace. En una acción que escribe (timbrar el REP, cancelar un cobro) el
 * backend pudo haberla aplicado, así que su resultado es desconocido; en una
 * lectura (el CFDI oficial, `officialCfdiErrorMessage`) solo dice que el
 * archivo no llegó. Regla única para ambos (EC-859). El timeout se reconoce con
 * `isRequestTimeoutError` (`ETIMEDOUT` desde EC-939); un `ECONNABORTED` del
 * navegador tampoco trae respuesta, así que sigue contando. Una respuesta
 * exitosa que no es JSON (`isNonJsonResponseError`, EC-1104) también: la página
 * de un proxy con 200 no dice si el backend aplicó la acción.
 */
export const isActionOutcomeUnknown = (error: unknown): boolean => {
  if (!isAxiosError(error)) return false;
  if (isRequestTimeoutError(error)) return true;
  if (isNonJsonResponseError(error)) return true;
  if (!error.response) return true;
  return GATEWAY_STATUSES.has(error.response.status);
};

/**
 * SOLO para las altas de Pagos y Cobros, las únicas que viajan con
 * `Idempotency-Key` (EC-1030); toda otra acción sigue con
 * `isActionOutcomeUnknown`. Lo mismo que esa, pero además CUALQUIER 5xx
 * deja el resultado como desconocido. Reenviar con la misma clave y el mismo
 * cuerpo nunca duplica el documento, así que tratar un 500 como "sin respuesta"
 * solo cuesta un reintento y evita afirmar que no se guardó nada.
 */
export const isCreateOutcomeUnknown = (error: unknown): boolean =>
  isActionOutcomeUnknown(error) ||
  (isAxiosError(error) && (error.response?.status ?? 0) >= 500);

/**
 * Causa corta, en español, de una petición que se quedó sin respuesta legible
 * (`isCreateOutcomeUnknown`), para anteponerla a qué pudo haber pasado con el
 * documento. Nunca el texto crudo de axios ("Network Error") ni el cuerpo de un
 * 5xx (EC-1087). A diferencia de `requestFailureMessage`, no invita a
 * reintentar: en un alta SIN `Idempotency-Key` reintentar a ciegas puede
 * duplicar el documento.
 */
export const unknownOutcomeCause = (error: unknown): string => {
  if (isRequestTimeoutError(error)) return "El servidor tardó demasiado en responder.";
  if (isAxiosError(error) && !error.response) return "No llegó la respuesta del servidor.";
  return "El servidor respondió con un error.";
};

/**
 * El mensaje legible que trae un 5xx, si trae uno (EC-1087): `detail`, `error`
 * o `non_field_errors` de un cuerpo JSON, o un texto plano que no sea HTML.
 * Una página HTML o un cuerpo vacío dan `undefined` (se queda el texto de
 * respaldo). Se muestra JUNTO al aviso de resultado desconocido: que el
 * servidor explique qué falló no prueba que no se haya guardado nada.
 */
export const readableServerErrorMessage = (error: unknown): string | undefined => {
  if (!isAxiosError(error) || (error.response?.status ?? 0) < 500) return undefined;
  const data: unknown = error.response?.data;
  if (typeof data === "string") return readableTextBody(data);
  if (!data || typeof data !== "object" || Array.isArray(data)) return undefined;
  const body = data as Record<string, unknown>;
  const message =
    firstNonBlankDrfMessage(body.detail) ??
    firstNonBlankDrfMessage(body.error) ??
    firstNonBlankDrfMessage(body.non_field_errors);
  return message && !looksLikeHtml(message) ? message.trim() : undefined;
};

/**
 * Causa de un resultado desconocido, con el mensaje legible del 5xx si lo trae:
 * "El servidor respondió con un error: <mensaje>." (EC-1087).
 */
export const unknownOutcomeCauseWithDetail = (error: unknown): string => {
  const detail = readableServerErrorMessage(error);
  if (!detail) return unknownOutcomeCause(error);
  const sentence = /[.!?]$/.test(detail) ? detail : `${detail}.`;
  return `El servidor respondió con un error: ${sentence}`;
};
