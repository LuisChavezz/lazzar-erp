import { isAxiosError } from "axios";
import { firstDrfMessage } from "./firstDrfMessage";

/**
 * Mensaje de un 403 al cargar un selector (p. ej. `wms/pickings/selector/` sin
 * `C-WMS-PACKING`): el `detail` del backend, o un texto genérico si no viene.
 * `null` si el error no es un 403: ese sí se puede reintentar.
 */
export function selectorForbiddenMessage(error: unknown): string | null {
  if (!isAxiosError(error) || error.response?.status !== 403) return null;
  const data: unknown = error.response.data;
  const detail =
    data && typeof data === "object" && !Array.isArray(data)
      ? firstDrfMessage((data as Record<string, unknown>).detail)
      : undefined;
  return detail ?? "No tienes permiso para consultar esta lista.";
}
