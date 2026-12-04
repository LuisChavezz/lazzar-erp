import { isAxiosError } from "axios";
import { isCreateOutcomeUnknown } from "./actionOutcome";
import { firstDrfMessage } from "./firstDrfMessage";

/** El documento de un alta con `Idempotency-Key`, para los textos (EC-1030). */
export type PendingCreateDocument = "pago" | "cobro";

/** Lo que dijo el reenvío de un alta que se quedó sin respuesta. */
export type PendingRetryOutcome =
  /** Sigue sin saberse: el envío sigue pendiente y el módulo bloqueado. */
  | { kind: "pending"; message: string }
  /** Respuesta definitiva sin documento que mostrar: se libera el bloqueo. */
  | { kind: "resolved"; message: string }
  /**
   * Otro error definitivo (un `400` de validación, un `403`): el backend no
   * guardó nada ni consumió la clave. Se libera y se muestra como hoy.
   */
  | { kind: "failed" };

/** El reenvío también se quedó sin respuesta. */
export const PENDING_RETRY_LOST_MESSAGE =
  "Sigue sin llegar la respuesta del servidor. Vuelve a reintentar el envío.";

/** Aviso del bloqueo: por qué no se puede registrar otro documento. */
export const pendingCreateNoticeText = (documento: PendingCreateDocument) =>
  `No llegó la respuesta del servidor: el ${documento} pudo haberse registrado. Para no duplicarlo, no se puede registrar otro hasta reintentar este envío.`;

/** `404` del reenvío: el documento existe, pero el usuario ya no lo ve (su sucursal). */
export const pendingCreateNoAccessMessage = (documento: PendingCreateDocument) =>
  `El ${documento} se registró, pero ya no tienes acceso a él.`;

/** `201` del reenvío con el documento ya cancelado. */
export const pendingCreateCancelledMessage = (documento: PendingCreateDocument) =>
  `El ${documento} se registró, pero después fue cancelado.`;

/**
 * Clasifica el error del REENVÍO de un alta con `Idempotency-Key` (mismo cuerpo
 * y misma clave), según el contrato de nucleo-erp (EC-1031):
 *
 * - sin respuesta, timeout, petición abortada o 5xx: sigue pendiente;
 * - `409` con lista (`["Otra operación está modificando…"]`): otra petición con
 *   la misma clave sigue en curso; reintentable, sigue pendiente;
 * - `409 {"detail": "… ya fue eliminado."}`: el documento se creó y luego se
 *   eliminó; definitivo, con el texto del backend;
 * - `404`: el documento existe, pero el usuario ya no lo ve. El `detail` de DRF
 *   viene en inglés y nunca se muestra: va el texto propio;
 * - `400 {"idempotency_key": [...]}`: definitivo, con el texto del backend;
 * - cualquier otra respuesta: `failed` (nada se guardó; la clave no se consumió).
 */
export function classifyPendingRetryError(
  error: unknown,
  documento: PendingCreateDocument,
): PendingRetryOutcome {
  if (isCreateOutcomeUnknown(error)) return { kind: "pending", message: PENDING_RETRY_LOST_MESSAGE };
  if (!isAxiosError(error) || !error.response) return { kind: "failed" };
  const { status, data } = error.response;
  const body = typeof data === "object" && data !== null ? (data as Record<string, unknown>) : null;

  if (status === 409) {
    const detail = body && !Array.isArray(body) ? firstDrfMessage(body.detail) : undefined;
    if (detail) return { kind: "resolved", message: detail };
    return {
      kind: "pending",
      message: firstDrfMessage(data) ?? "Otra operación está modificando estos registros. Intenta de nuevo.",
    };
  }
  if (status === 404) return { kind: "resolved", message: pendingCreateNoAccessMessage(documento) };
  if (status === 400 && body && "idempotency_key" in body) {
    const message = firstDrfMessage(body.idempotency_key);
    if (message) return { kind: "resolved", message };
  }
  return { kind: "failed" };
}
