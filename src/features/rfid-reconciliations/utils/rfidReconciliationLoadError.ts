import { isAxiosError } from "axios";
import { forbiddenDetailMessage, isForbiddenError } from "@/src/utils/drfWriteErrors";
import { requestFailureMessage } from "@/src/utils/requestFailureMessage";

/**
 * Mensaje del `ErrorState` cuando falla la carga de un encuadre (el `404` lo
 * pinta aparte el diálogo). Nunca el texto de axios ni un cuerpo HTML
 * (EC-1090):
 * - sin respuesta legible (timeout, red, 5xx sin cuerpo): `requestFailureMessage`;
 * - `403`: el motivo del backend tal cual (`forbiddenDetailMessage`) o un
 *   respaldo de permiso, sin invitar a reintentar;
 * - otro `4xx`: un respaldo sin "Intenta de nuevo" (repetir no lo arregla);
 * - lo demás (un 5xx con cuerpo, un error que no es de axios): reintentar.
 */
export const rfidReconciliationLoadErrorMessage = (error: unknown): string => {
  const unreadable = requestFailureMessage(error);
  if (unreadable) return unreadable;
  if (isForbiddenError(error)) {
    return forbiddenDetailMessage(error) ?? "No tienes permiso para ver este encuadre.";
  }
  const status = isAxiosError(error) ? error.response?.status : undefined;
  if (status !== undefined && status >= 400 && status < 500) return "No se pudo cargar el encuadre.";
  return "No se pudo cargar el encuadre. Intenta de nuevo.";
};
