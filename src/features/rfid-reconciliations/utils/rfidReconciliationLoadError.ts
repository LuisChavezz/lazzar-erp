import { isAxiosError } from "axios";
import {
  forbiddenDetailMessage,
  isClientError,
  isForbiddenError,
  looksLikeHtml,
} from "@/src/utils/drfWriteErrors";
import { firstDrfFieldMessage } from "@/src/utils/firstDrfFieldMessage";
import { requestFailureMessage } from "@/src/utils/requestFailureMessage";

/** El 404 del detalle: otra empresa o un encuadre que ya no existe. */
export const RFID_RECONCILIATION_NOT_FOUND_MESSAGE = "No tienes acceso a este encuadre o ya no existe.";

/** "No se pudo cargar el encuadre #39." (sin número si no se pasa). */
const loadFailedText = (id?: number) => `No se pudo cargar el encuadre${id ? ` #${id}` : ""}.`;

/**
 * ¿Vale la pena ofrecer "Reintentar" tras una carga fallida? Solo un error de
 * la petición (axios) que no sea un 4xx definitivo: red, timeout, 5xx, 408 y
 * 429, el mismo criterio que la política de reintento del detalle
 * (`retryUnlessClientError`). Cualquier otro 4xx da la misma respuesta al
 * repetirlo, y un error que no es de axios (una respuesta con otra forma, un
 * fallo del código) también (EC-1099).
 */
export const isRetryableRfidReconciliationLoadError = (error: unknown): boolean =>
  isAxiosError(error) && !isClientError(error);

/** Mensaje del backend de un 400/409 (`detail`, `non_field_errors` o un campo), si es legible. */
const backendRejectionMessage = (error: unknown): string | undefined => {
  const status = isAxiosError(error) ? error.response?.status : undefined;
  if (status !== 400 && status !== 409) return undefined;
  const message = firstDrfFieldMessage(error);
  return message?.trim() && !looksLikeHtml(message) ? message : undefined;
};

/** El motivo concreto de la falla, o `undefined` si solo cabe el respaldo. */
const loadErrorReason = (error: unknown): string | undefined => {
  const unreadable = requestFailureMessage(error);
  if (unreadable) return unreadable;
  if (isForbiddenError(error)) {
    return forbiddenDetailMessage(error) ?? "No tienes permiso para ver este encuadre.";
  }
  if (!isRetryableRfidReconciliationLoadError(error)) return backendRejectionMessage(error);
  return undefined;
};

/**
 * Mensaje del `ErrorState` cuando falla la carga de un encuadre (el `404` lo
 * pinta aparte el diálogo). Nunca el texto de axios ni HTML (EC-1090). Solo
 * los errores reintentables (`isRetryableRfidReconciliationLoadError`)
 * invitan a intentar de nuevo:
 * - sin respuesta legible (timeout, red, 5xx sin cuerpo): `requestFailureMessage`;
 * - `403`: el motivo del backend tal cual (`forbiddenDetailMessage`) o un
 *   respaldo de permiso;
 * - `400` y `409`: el mensaje del backend tal cual (`detail`,
 *   `non_field_errors` o el de un campo), o el respaldo si no trae uno
 *   legible (en blanco o HTML); otro `4xx`, el respaldo (EC-1099);
 * - un error que no es de axios: el respaldo, sin invitar a reintentar;
 * - lo demás (un 5xx con cuerpo, 408, 429): el respaldo con "Intenta de nuevo".
 *
 * Con `id`, el mensaje dice qué encuadre falló: el respaldo lleva el número
 * ("No se pudo cargar el encuadre #39.") y un motivo concreto va detrás de él
 * ("No se pudo cargar el encuadre #39. <motivo>"). Sin `id`, el mensaje es solo
 * el motivo o el respaldo sin número.
 */
export const rfidReconciliationLoadErrorMessage = (error: unknown, id?: number): string => {
  const reason = loadErrorReason(error);
  const failed = loadFailedText(id);
  if (reason === undefined) {
    return isRetryableRfidReconciliationLoadError(error) ? `${failed} Intenta de nuevo.` : failed;
  }
  return id ? `${failed} ${reason}` : reason;
};

