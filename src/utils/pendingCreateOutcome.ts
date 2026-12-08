import { AxiosHeaders, isAxiosError } from "axios";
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

/**
 * Respaldo para una respuesta SIN `X-Error-Code` (un backend anterior a
 * nucleo-erp#1767, o un proxy que quite el encabezado): texto exacto del `409`
 * reintentable (`CONCURRENT_OPERATION_MESSAGE`).
 */
const CONCURRENT_OPERATION_MESSAGE =
  "Otra operación está modificando estos registros en este momento. Intente de nuevo.";

/** Respaldo sin `X-Error-Code`: fin del texto del `409` de un documento ya eliminado (`MENSAJE_YA_NO_EXISTE`). */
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

/** Códigos estables de `X-Error-Code` en las altas idempotentes (nucleo-erp#1767). */
type IdempotentCreateErrorCode =
  | "operacion_concurrente"
  | "idempotency_conflict"
  | "idempotency_key_invalid"
  | "idempotency_mismatch";

const ERROR_CODES: readonly IdempotentCreateErrorCode[] = [
  "operacion_concurrente",
  "idempotency_conflict",
  "idempotency_key_invalid",
  "idempotency_mismatch",
];

/** El `X-Error-Code` de la respuesta si es uno conocido; `undefined` si falta o es otro. */
const errorCodeHeader = (headers: unknown): IdempotentCreateErrorCode | undefined => {
  const raw =
    headers instanceof AxiosHeaders
      ? headers.get("x-error-code")
      : typeof headers === "object" && headers !== null
        ? (headers as Record<string, unknown>)["x-error-code"]
        : undefined;
  const value = typeof raw === "string" ? raw.trim() : undefined;
  return ERROR_CODES.find((code) => code === value);
};

/** `idempotency_mismatch` sin texto en el cuerpo (no debería pasar). */
const pendingCreateMismatchMessage = (documento: PendingCreateDocument) =>
  `Este ${documento} ya se registró con otros datos. Revisa el listado antes de registrar otro.`;

/** El texto de un `400 {"idempotency_key": [...]}`. */
const idempotencyKeyText = (data: unknown): string | undefined =>
  typeof data === "object" && data !== null && "idempotency_key" in data
    ? firstDrfMessage((data as { idempotency_key?: unknown }).idempotency_key)
    : undefined;

/** El texto de un `409` de finanzas: lista (`["…"]`) o `{"detail": "…"}`. */
const conflictText = (data: unknown): string | undefined => {
  if (Array.isArray(data)) return firstDrfMessage(data);
  if (typeof data === "object" && data !== null) return firstDrfMessage((data as { detail?: unknown }).detail);
  return undefined;
};

/**
 * Clasifica el error del REENVÍO de un alta con `Idempotency-Key` (mismo cuerpo
 * y misma clave), según el contrato de nucleo-erp (EC-1031, #1767):
 *
 * - sin respuesta, timeout, petición abortada o 5xx: sigue pendiente;
 * - `401`, `403` o un error que no es de HTTP: sigue pendiente. El backend revisa
 *   sesión y permiso ANTES de repetir el alta, así que no prueban que no se
 *   guardó nada;
 * - `404`: el documento existe, pero el usuario ya no lo ve. El `detail` de DRF
 *   viene en inglés y nunca se muestra: resuelto, con el texto propio.
 *
 * Los `409` y los `400` de la clave se distinguen por el encabezado
 * `X-Error-Code` (el cuerpo no trae el código), con el texto del backend:
 *
 * - `operacion_concurrente` (409): otra petición con la misma clave sigue en
 *   curso; reintentable, sigue pendiente;
 * - `idempotency_conflict` (409): se registró y luego se eliminó; resuelto;
 * - `idempotency_mismatch` (400): la clave ya registró un documento con otros
 *   datos; resuelto;
 * - `idempotency_key_invalid` (400): la clave no es un UUID; el backend no guardó
 *   nada: `failed`.
 *
 * Sin el encabezado (o con un código desconocido) se conserva la clasificación
 * anterior por el texto, para no liberar un alta que sigue en curso:
 * `409` "Otra operación está modificando…" → pendiente; `409` "… ya fue
 * eliminado." → resuelto; `400 {"idempotency_key": [...]}` → resuelto.
 *
 * Cualquier otra respuesta (otro `409`, un `400` de validación): `failed`.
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

  if (status === 404) return { kind: "resolved", message: pendingCreateNoAccessMessage(documento) };

  switch (errorCodeHeader(response.headers)) {
    case "operacion_concurrente":
      return { kind: "pending", message: conflictText(data) ?? CONCURRENT_OPERATION_MESSAGE };
    case "idempotency_conflict":
      return { kind: "resolved", message: conflictText(data) ?? `El ${documento} ${DELETED_SUFFIX}` };
    case "idempotency_mismatch":
      return { kind: "resolved", message: idempotencyKeyText(data) ?? pendingCreateMismatchMessage(documento) };
    case "idempotency_key_invalid":
      return { kind: "failed" };
    case undefined:
      break;
  }

  // Respaldo sin `X-Error-Code`: la clasificación por el texto de antes de #1767.
  if (status === 409) {
    const text = conflictText(data);
    if (text === CONCURRENT_OPERATION_MESSAGE) return { kind: "pending", message: text };
    if (text?.endsWith(DELETED_SUFFIX)) return { kind: "resolved", message: text };
    return { kind: "failed" };
  }
  if (status === 400) {
    const message = idempotencyKeyText(data);
    if (message) return { kind: "resolved", message };
  }
  return { kind: "failed" };
}
