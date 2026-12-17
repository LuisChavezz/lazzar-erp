import { firstDrfMessage, firstNonBlankDrfMessage } from "@/src/utils/firstDrfMessage";

/**
 * Claves del 400 de `PATCH /ventas/pedidos/{id}/` desde la cabecera del detalle
 * (`useUpdatePedidoHeader`) que se muestran en el toast, en orden de
 * prioridad. Mismo criterio que `useProgramarPedido`, más las de campo: aquí no
 * hay formulario donde marcarlas, así que su mensaje también va al toast.
 *
 * - `permiso`: el cuerpo trae `clasificacion`/`fecha_confirmacion` y el usuario
 *   no es mesa de control — HTTP 400 con el mensaje plano bajo la clave, no un
 *   403.
 * - `detail`: `APIException` genéricos de DRF.
 * - `clasificacion` / `fecha_confirmacion` / `non_field_errors`: validación.
 * - `descuento_global`: desde nucleo-erp#1915 cualquier guardado del pedido
 *   recalcula sus totales, y uno cuyo descuento guardado supera la suma de sus
 *   renglones (o es negativo) responde `{"descuento_global": [...]}` aunque el
 *   PATCH solo traiga la clasificación.
 */
const MESSAGE_KEYS = [
  "permiso",
  "detail",
  "clasificacion",
  "fecha_confirmacion",
  "non_field_errors",
  "descuento_global",
] as const;

/** ¿Una lista SOLO de mensajes (`["…"]`), el error de campo de DRF? */
const isMessageList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

/**
 * Mensaje de un cuerpo de error del PATCH, sea cual sea su estatus (400, 403…):
 *
 * - ARREGLO en la raíz (`["…"]`): `ValidationError("texto")` no ligado a campo.
 * - Objeto: las claves de `MESSAGE_KEYS` en orden (`detail` cubre el 403 de
 *   las clases de permiso de DRF), luego el `{ error }` que usan otras vistas
 *   del backend y, al final, el primer mensaje de CUALQUIER clave de la raíz
 *   cuyo valor sea una lista de mensajes: un error de campo nuevo del backend
 *   (`anticipo`, un cargo negativo…) llega con su texto en vez del genérico.
 */
export const extractPedidoHeaderErrorMessage = (data: unknown): string | undefined => {
  if (Array.isArray(data)) {
    for (const entry of data) {
      const message = firstDrfMessage(entry);
      if (message) return message;
    }
    return undefined;
  }
  if (!data || typeof data !== "object") return undefined;
  const body = data as Record<string, unknown>;
  for (const key of MESSAGE_KEYS) {
    const message = firstDrfMessage(body[key]);
    if (message) return message;
  }
  if (typeof body.error === "string" && body.error) return body.error;
  for (const value of Object.values(body)) {
    const message = isMessageList(value) ? firstNonBlankDrfMessage(value) : undefined;
    if (message) return message;
  }
  return undefined;
};
