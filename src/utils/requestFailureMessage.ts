import { isAxiosError } from "axios";
import { looksLikeHtml } from "./drfWriteErrors";
import { REQUEST_TIMEOUT_MESSAGE, isRequestTimeoutError } from "./requestTimeout";
import { isNonJsonResponseError } from "./assertJsonResponse";

/** La petición no llegó al servidor o su respuesta no llegó (red caída, CORS por un corte). */
export const NETWORK_ERROR_MESSAGE = "No se pudo conectar con el servidor. Revisa tu conexión e intenta de nuevo.";

/** Un 5xx sin un mensaje legible del backend (una página HTML, un cuerpo vacío). */
export const SERVER_ERROR_MESSAGE = "El servidor no pudo completar la solicitud. Intenta de nuevo.";

/**
 * Un cuerpo de error en texto plano que SÍ es un mensaje: no vacío y no una
 * página HTML (un 500 de Django, un 502 del proxy). `undefined` si no lo es.
 */
export const readableTextBody = (data: unknown): string | undefined => {
  if (typeof data !== "string") return undefined;
  const text = data.trim();
  return text.length > 0 && !looksLikeHtml(text) ? text : undefined;
};

/**
 * El motivo, en español, de una petición que se quedó SIN respuesta legible:
 * timeout (`REQUEST_TIMEOUT_MESSAGE`), sin respuesta (`NETWORK_ERROR_MESSAGE`)
 * o un 5xx sin JSON ni texto legible (`SERVER_ERROR_MESSAGE`). Una respuesta
 * exitosa que no es JSON (`isNonJsonResponseError`, EC-1104) cuenta como esa
 * última: su cuerpo (una página de un proxy) no es un mensaje del backend.
 * Nunca devuelve el texto crudo de axios ("Network Error", "timeout of 30000ms
 * exceeded").
 *
 * `undefined` cuando el backend sí respondió algo que se puede mostrar (un
 * `400`/`403`/`409` con su mensaje, que se muestra tal cual) o el error no es
 * de axios: decide el parser de cada alta (EC-1082).
 */
export const requestFailureMessage = (error: unknown): string | undefined => {
  if (!isAxiosError(error)) return undefined;
  if (isRequestTimeoutError(error)) return REQUEST_TIMEOUT_MESSAGE;
  if (isNonJsonResponseError(error)) return SERVER_ERROR_MESSAGE;
  const response = error.response;
  if (!response) return NETWORK_ERROR_MESSAGE;
  if (response.status >= 500) {
    const { data } = response;
    const hasJson = typeof data === "object" && data !== null;
    if (!hasJson && !readableTextBody(data)) return SERVER_ERROR_MESSAGE;
  }
  return undefined;
};
