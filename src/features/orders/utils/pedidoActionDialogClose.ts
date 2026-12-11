import { isAxiosError } from "axios";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import { firstNonBlankDrfMessage } from "@/src/utils/firstDrfMessage";

/**
 * Claves de un 400 que dicen que la acción sobre el pedido ya no tiene caso
 * (`retener/`, nucleo-erp#1352): `permiso` (no es Mesa de Control) y `pedido`
 * ("El pedido ya está retenido.", "El pedido está cancelado.").
 */
const TERMINAL_KEYS = ["permiso", "pedido"] as const;

/**
 * ¿Debe cerrarse el diálogo de RETENER un pedido tras este error? Solo con un 404 (el pedido ya no existe) o un 400 cuyo rechazo viene
 * en `permiso` o `pedido`: reintentar no lo arregla y el toast trae el motivo.
 *
 * Cualquier otro error (otro 400, un 403, un 409, red o 5xx) deja el diálogo
 * abierto con el motivo capturado (EC-1087). Se decide por la CLAVE del
 * rechazo, no por su estatus: un 400 nuevo y corregible no debe tirar lo que
 * el usuario escribió.
 */
export const closesPedidoActionDialog = (error: unknown): boolean => {
  if (isNotFoundError(error)) return true;
  if (!isAxiosError(error) || error.response?.status !== 400) return false;
  const data: unknown = error.response.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  const body = data as Record<string, unknown>;
  return TERMINAL_KEYS.some((key) => Boolean(firstNonBlankDrfMessage(body[key])));
};

/**
 * ¿Debe cerrarse el diálogo de CANCELAR un pedido tras este error? Solo con un
 * 404 (el pedido ya no existe; `useCancelPedido` lo trata como cancelado).
 *
 * A diferencia de Retener, aquí un 400 en `pedido` SÍ se puede corregir: "Tiene
 * documentos vivos: picking, packing. Cancélalos primero." se resuelve
 * cancelando esos documentos y reintentando. Así que cualquier 400, 403 o 409
 * deja el diálogo abierto con el motivo capturado, y el toast trae el mensaje
 * del backend (EC-1087).
 */
export const closesPedidoCancelDialog = (error: unknown): boolean => isNotFoundError(error);
