import { detailLoadErrorMessage, isRetryableLoadError } from "@/src/utils/detailLoadError";

/** El 404 del detalle: otra empresa o un encuadre que ya no existe. */
export const RFID_RECONCILIATION_NOT_FOUND_MESSAGE = "No tienes acceso a este encuadre o ya no existe.";

/**
 * ¿Vale la pena ofrecer "Reintentar" tras una carga fallida del encuadre? El
 * criterio compartido de los detalles (`isRetryableLoadError`): red, timeout,
 * 5xx, 408 y 429, el mismo que la política de reintento del detalle
 * (`retryUnlessClientError`, EC-1099).
 */
export const isRetryableRfidReconciliationLoadError = isRetryableLoadError;

/**
 * Mensaje del `ErrorState` cuando falla la carga de un encuadre (el `404` lo
 * pinta aparte el diálogo): `detailLoadErrorMessage`, con "el encuadre" y su
 * respaldo de permiso. Con `id`, el mensaje dice qué encuadre falló ("No se
 * pudo cargar el encuadre #39."); lo usan el diálogo de detalle y Nueva
 * Recepción con `?encuadre=`.
 */
export const rfidReconciliationLoadErrorMessage = (error: unknown, id?: number): string =>
  detailLoadErrorMessage(error, {
    subject: "el encuadre",
    id,
    forbiddenFallback: "No tienes permiso para ver este encuadre.",
  });
