import { isAxiosError } from "axios";
import { isCreateOutcomeUnknown } from "./actionOutcome";
import { firstDrfMessage } from "./firstDrfMessage";

/** El documento de un alta con `Idempotency-Key`, para los textos (EC-1030). */
export type PendingCreateDocument = "pago" | "cobro";

/** Lo que dijo el reenvío de un alta que se quedó sin respuesta. */
export type PendingRetryOutcome =
  /**
   * Sigue sin saberse: el envío sigue pendiente y el módulo bloqueado.
   * `serverError`: fue un 5xx (para avisar cuando se repite).
   */
  | { kind: "pending"; message: string; serverError?: boolean }
  /**
   * Respuesta definitiva y el documento SÍ se registró (aunque luego se
   * eliminara o ya no se vea): se libera el bloqueo y se cierra el alta.
   */
  | { kind: "resolved"; message: string }
  /**
   * Otro error definitivo (un `400` de validación, otro `409`): el backend no
   * guardó nada ni consumió la clave. Se libera y se muestra como el alta normal.
   */
  | { kind: "failed" };

/** El reenvío también se quedó sin respuesta. */
export const PENDING_RETRY_LOST_MESSAGE =
  "Sigue sin llegar la respuesta del servidor. Vuelve a reintentar el envío.";

/** El reenvío no pudo confirmarse: sin sesión o sin permiso (`401`/`403`), o un fallo del cliente. */
export const PENDING_RETRY_UNCONFIRMED_MESSAGE =
  "No se pudo confirmar el envío. Revisa tu sesión y tus permisos y vuelve a reintentarlo.";

/** Tras varios 5xx seguidos al reintentar. */
export const PENDING_RETRY_SERVER_ERROR_HINT =
  "El servidor sigue respondiendo con error. Revisa el listado antes de volver a capturar; si persiste, recarga la página o contacta a soporte.";

/** Texto exacto del `409` reintentable de nucleo-erp (`CONCURRENT_OPERATION_MESSAGE`). */
const CONCURRENT_OPERATION_MESSAGE =
  "Otra operación está modificando estos registros en este momento. Intente de nuevo.";

/** Fin del texto del `409` de un documento ya eliminado (`MENSAJE_YA_NO_EXISTE`). */
const DELETED_SUFFIX = "registrado con este envío ya fue eliminado.";

/** Aviso del bloqueo: por qué no se puede registrar otro documento. */
export const pendingCreateNoticeText = (documento: PendingCreateDocument) =>
  `No llegó la respuesta del servidor: el ${documento} pudo haberse registrado. Para no duplicarlo, no se puede registrar otro hasta reintentar este envío.`;

/** `404` del reenvío: el documento existe, pero el usuario ya no lo ve (su sucursal). */
export const pendingCreateNoAccessMessage = (documento: PendingCreateDocument) =>
  `El ${documento} se registró, pero ya no tienes acceso a él.`;

/** `201` del reenvío con el documento ya cancelado. */
export const pendingCreateCancelledMessage = (documento: PendingCreateDocument) =>
  `El ${documento} se registró, pero después fue cancelado.`;

/** El texto de un `409` de finanzas: lista (`["…"]`) o `{"detail": "…"}`. */
const conflictText = (data: unknown): string | undefined => {
  if (Array.isArray(data)) return firstDrfMessage(data);
  if (typeof data === "object" && data !== null) return firstDrfMessage((data as { detail?: unknown }).detail);
  return undefined;
};

/**
 * Clasifica el error del REENVÍO de un alta con `Idempotency-Key` (mismo cuerpo
 * y misma clave), según el contrato de nucleo-erp (EC-1031). El backend no manda
 * el `code` de sus excepciones en el cuerpo (DRF solo deja `detail`), así que
 * los `409` se distinguen por su TEXTO:
 *
 * - sin respuesta, timeout, petición abortada o 5xx: sigue pendiente;
 * - `401`, `403` o un error que no es de HTTP: sigue pendiente. El backend revisa
 *   sesión y permiso ANTES de repetir el alta, así que no prueban que no se
 *   guardó nada;
 * - `409` "Otra operación está modificando…": otra petición con la misma clave
 *   sigue en curso; reintentable, sigue pendiente;
 * - `409` "… registrado con este envío ya fue eliminado.": se registró y luego se
 *   eliminó; resuelto, con el texto del backend;
 * - `404`: el documento existe, pero el usuario ya no lo ve. El `detail` de DRF
 *   viene en inglés y nunca se muestra: resuelto, con el texto propio;
 * - `400 {"idempotency_key": [...]}`: resuelto, con el texto del backend;
 * - cualquier otra respuesta (otro `409`, un `400` de validación): `failed`.
 */
export function classifyPendingRetryError(
  error: unknown,
  documento: PendingCreateDocument,
): PendingRetryOutcome {
  if (!isAxiosError(error)) return { kind: "pending", message: PENDING_RETRY_UNCONFIRMED_MESSAGE };
  if (isCreateOutcomeUnknown(error)) {
    return {
      kind: "pending",
      message: PENDING_RETRY_LOST_MESSAGE,
      serverError: (error.response?.status ?? 0) >= 500,
    };
  }
  const response = error.response;
  if (!response) return { kind: "pending", message: PENDING_RETRY_LOST_MESSAGE };
  const { status, data } = response;
  if (status === 401 || status === 403) return { kind: "pending", message: PENDING_RETRY_UNCONFIRMED_MESSAGE };

  if (status === 409) {
    const text = conflictText(data);
    if (text === CONCURRENT_OPERATION_MESSAGE) return { kind: "pending", message: text };
    if (text?.endsWith(DELETED_SUFFIX)) return { kind: "resolved", message: text };
    return { kind: "failed" };
  }
  if (status === 404) return { kind: "resolved", message: pendingCreateNoAccessMessage(documento) };
  if (status === 400 && typeof data === "object" && data !== null && "idempotency_key" in data) {
    const message = firstDrfMessage((data as { idempotency_key?: unknown }).idempotency_key);
    if (message) return { kind: "resolved", message };
  }
  return { kind: "failed" };
}
