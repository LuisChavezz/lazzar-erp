import {
  drfActionErrorMessage,
  forbiddenDetailMessage,
  isClientError,
  isForbiddenError,
} from "@/src/utils/drfWriteErrors";
import { requestFailureMessage } from "@/src/utils/requestFailureMessage";

/** El 404 del detalle: otra empresa o un encuadre que ya no existe. */
export const RFID_RECONCILIATION_NOT_FOUND_MESSAGE = "No tienes acceso a este encuadre o ya no existe.";

const LOAD_FALLBACK = "No se pudo cargar el encuadre.";

/**
 * ¿Vale la pena ofrecer "Reintentar" tras una carga fallida? El mismo criterio
 * que la política de reintento del detalle (`retryUnlessClientError`): red,
 * timeout, 5xx, 408 y 429 sí; cualquier otro 4xx no, porque repetir la
 * petición da la misma respuesta (EC-1099).
 */
export const isRetryableRfidReconciliationLoadError = (error: unknown): boolean => !isClientError(error);

/**
 * Mensaje del `ErrorState` cuando falla la carga de un encuadre (el `404` lo
 * pinta aparte el diálogo). Nunca el texto de axios ni un cuerpo HTML
 * (EC-1090). Solo los errores reintentables
 * (`isRetryableRfidReconciliationLoadError`) invitan a intentar de nuevo:
 * - sin respuesta legible (timeout, red, 5xx sin cuerpo): `requestFailureMessage`;
 * - `403`: el motivo del backend tal cual (`forbiddenDetailMessage`) o un
 *   respaldo de permiso;
 * - `400` y `409`: el mensaje del backend tal cual (`drfActionErrorMessage`),
 *   o el respaldo si no trae uno legible; otro `4xx`, el respaldo (EC-1099);
 * - lo demás (un 5xx con cuerpo, 408, 429, un error que no es de axios): el
 *   respaldo con "Intenta de nuevo".
 */
export const rfidReconciliationLoadErrorMessage = (error: unknown): string => {
  const unreadable = requestFailureMessage(error);
  if (unreadable) return unreadable;
  if (isForbiddenError(error)) {
    return forbiddenDetailMessage(error) ?? "No tienes permiso para ver este encuadre.";
  }
  if (!isRetryableRfidReconciliationLoadError(error)) {
    // `drfActionErrorMessage` no descarta un mensaje en blanco del 400.
    const message = drfActionErrorMessage(error, LOAD_FALLBACK, RFID_RECONCILIATION_NOT_FOUND_MESSAGE);
    return message.trim() ? message : LOAD_FALLBACK;
  }
  return `${LOAD_FALLBACK} Intenta de nuevo.`;
};
