import { isAxiosError } from "axios";
import { forbiddenDetailMessage, isClientError, isForbiddenError, looksLikeHtml } from "./drfWriteErrors";
import { firstDrfFieldMessage } from "./firstDrfFieldMessage";
import { readableTextBody, requestFailureMessage } from "./requestFailureMessage";

/**
 * ¿Vale la pena ofrecer "Reintentar" tras la carga fallida de un detalle? Solo
 * un error de la petición (axios) que no sea un 4xx definitivo: red, timeout,
 * 5xx, 408 y 429, el mismo criterio que la política de reintento de la
 * consulta (`retryUnlessClientError`). Cualquier otro 4xx da la misma
 * respuesta al repetirlo, y un error que no es de axios (una respuesta con otra
 * forma, un fallo del código) también (EC-1099, EC-1101).
 */
export const isRetryableLoadError = (error: unknown): boolean => isAxiosError(error) && !isClientError(error);

/** Un mensaje que se puede mostrar: no vacío ni HTML. */
const readable = (message: string | undefined): string | undefined =>
  message?.trim() && !looksLikeHtml(message) ? message : undefined;

export interface DetailLoadErrorContext {
  /** Lo que no se pudo cargar, con su artículo: "el encuadre", "la recepción". */
  subject: string;
  /** Número del registro: el respaldo lo nombra ("No se pudo cargar el encuadre #39."). */
  id?: number;
  /** Texto de un `403` sin un motivo legible del backend. */
  forbiddenFallback: string;
  /**
   * Mensaje propio de un `400`/`409` cuando el endpoint lo arma distinto; si
   * devuelve `undefined` (o algo ilegible), se lee el de siempre.
   */
  rejectionMessage?: (error: unknown) => string | undefined;
}

/** Mensaje del backend de un 400/409 (`detail`, `non_field_errors` o un campo), si es legible. */
const backendRejectionMessage = (error: unknown, context: DetailLoadErrorContext): string | undefined => {
  const status = isAxiosError(error) ? error.response?.status : undefined;
  if (status !== 400 && status !== 409) return undefined;
  return readable(context.rejectionMessage?.(error)) ?? readable(firstDrfFieldMessage(error));
};

/**
 * El `{ error: "..." }` de primer nivel con que algunas vistas del backend
 * explican la falla (lo que lee `extractErrorMessage`), si es texto legible.
 */
const backendErrorField = (error: unknown): string | undefined => {
  const data = isAxiosError(error) ? error.response?.data : undefined;
  if (!data || typeof data !== "object" || Array.isArray(data)) return undefined;
  return readableTextBody((data as Record<string, unknown>).error);
};

/** El motivo concreto de la falla, o `undefined` si solo cabe el respaldo. */
const loadErrorReason = (error: unknown, context: DetailLoadErrorContext): string | undefined => {
  const unreadable = requestFailureMessage(error);
  if (unreadable) return unreadable;
  if (isForbiddenError(error)) {
    return forbiddenDetailMessage(error) ?? backendErrorField(error) ?? context.forbiddenFallback;
  }
  if (!isRetryableLoadError(error)) return backendRejectionMessage(error, context) ?? backendErrorField(error);
  return backendErrorField(error);
};

/**
 * Mensaje del `ErrorState` cuando falla la carga de un detalle (el `404`
 * definitivo lo pinta aparte cada diálogo). Nunca el texto de axios ni HTML
 * (EC-1090). Solo los errores reintentables (`isRetryableLoadError`) invitan a
 * intentar de nuevo:
 * - sin respuesta legible (timeout, red, 5xx sin cuerpo): `requestFailureMessage`;
 * - `403`: el motivo del backend tal cual (`forbiddenDetailMessage`, o su
 *   `{ error }`) o `forbiddenFallback`;
 * - `400` y `409`: el mensaje del backend tal cual (`rejectionMessage`, o
 *   `detail`, `non_field_errors` o el de un campo), o el respaldo si no trae
 *   uno legible (en blanco o HTML);
 * - cualquier otro estado con un `{ error: "..." }` legible: ese texto tal cual
 *   (EC-1101; sin él, el respaldo);
 * - un error que no es de axios: el respaldo, sin invitar a reintentar;
 * - lo demás (un 5xx con cuerpo, 408, 429): el respaldo con "Intenta de nuevo".
 *
 * El respaldo es "No se pudo cargar <subject>." y, con `id`, lleva el número
 * ("No se pudo cargar el encuadre #39."), con un motivo concreto detrás
 * ("No se pudo cargar el encuadre #39. <motivo>"). Sin `id`, el mensaje es solo
 * el motivo o el respaldo sin número.
 */
export const detailLoadErrorMessage = (error: unknown, context: DetailLoadErrorContext): string => {
  const reason = loadErrorReason(error, context);
  const failed = `No se pudo cargar ${context.subject}${context.id ? ` #${context.id}` : ""}.`;
  if (reason === undefined) {
    return isRetryableLoadError(error) ? `${failed} Intenta de nuevo.` : failed;
  }
  return context.id ? `${failed} ${reason}` : reason;
};
