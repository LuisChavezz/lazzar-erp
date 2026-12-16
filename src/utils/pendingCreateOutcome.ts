import { AxiosHeaders, isAxiosError } from "axios";
import { isCreateOutcomeUnknown } from "./actionOutcome";
import { firstDrfMessage } from "./firstDrfMessage";
import { SERVER_ERROR_MESSAGE, requestFailureMessage } from "./requestFailureMessage";

/**
 * El documento de un alta con `Idempotency-Key`, para los textos (EC-1030).
 * Desde EC-1082 también surtido (picking), embarque (packing), traspaso y
 * factura (onboarding), las altas que nucleo-erp#1814 hizo idempotentes; desde
 * EC-1098, las de Compras de nucleo-erp#1879: orden de compra (onboarding y
 * desde necesidades), recepción y factura de proveedor; desde EC-1110, la nota
 * de crédito de nucleo-erp#1885.
 */
export type PendingCreateDocument =
  | "pago"
  | "cobro"
  | "surtido"
  | "embarque"
  | "traspaso"
  | "factura"
  | "orden de compra"
  | "recepción"
  | "factura de proveedor"
  | "nota de crédito"
  | "inspección";

/** Las palabras que concuerdan con el documento: "el pago" / "la factura". */
interface DocumentWords {
  el: string;
  este: string;
  registrado: string;
  cancelado: string;
  eliminado: string;
  otro: string;
  /** "duplicarlo" / "duplicarla", "lo registra" / "la registra". */
  lo: string;
  /** "a él" / "a ella". */
  el_pronombre: string;
}

const MASCULINE: DocumentWords = {
  el: "el",
  este: "Este",
  registrado: "registrado",
  cancelado: "cancelado",
  eliminado: "eliminado",
  otro: "otro",
  lo: "lo",
  el_pronombre: "él",
};

const FEMININE: DocumentWords = {
  el: "la",
  este: "Esta",
  registrado: "registrada",
  cancelado: "cancelada",
  eliminado: "eliminada",
  otro: "otra",
  lo: "la",
  el_pronombre: "ella",
};

/** Los documentos en femenino: "la factura", "la orden de compra", "la recepción", "la nota de crédito". */
const FEMININE_DOCUMENTS: ReadonlySet<PendingCreateDocument> = new Set([
  "factura",
  "orden de compra",
  "recepción",
  "factura de proveedor",
  "nota de crédito",
  "inspección",
]);

export const wordsFor = (documento: PendingCreateDocument): DocumentWords =>
  FEMININE_DOCUMENTS.has(documento) ? FEMININE : MASCULINE;

/** Primera letra en mayúscula ("el pago" → "El pago"). */
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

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
  | {
      kind: "resolved";
      message: string;
      /** Duración del toast (ms) para un texto largo; sin ella, la del `<Toaster>`. */
      duration?: number;
    }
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

/**
 * La clasificación propia del módulo (`classifyRetryError`) falló: no se sabe en
 * qué quedó el documento, así que el envío sigue pendiente con su clave.
 */
export const PENDING_RETRY_CLASSIFY_FAILED_MESSAGE =
  "No se pudo confirmar en qué quedó el envío. Vuelve a reintentarlo; no se registra dos veces.";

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

/**
 * Respaldo sin `X-Error-Code`: fin del texto del `409` de un documento ya
 * eliminado (`MENSAJE_YA_NO_EXISTE`), en masculino y en femenino (factura).
 */
const DELETED_SUFFIXES = [
  "registrado con este envío ya fue eliminado.",
  "registrada con este envío ya fue eliminada.",
];

/** El texto del `409` de un documento ya eliminado, sin el del backend. */
const pendingCreateDeletedMessage = (documento: PendingCreateDocument) => {
  const w = wordsFor(documento);
  return `${capitalize(w.el)} ${documento} ${w.registrado} con este envío ya fue ${w.eliminado}.`;
};

/** Aviso del bloqueo: por qué no se puede registrar otro documento. */
export const pendingCreateNoticeText = (documento: PendingCreateDocument) => {
  const w = wordsFor(documento);
  // "pudo haberse registrado" no concuerda en género (pasiva refleja).
  return `No llegó la respuesta del servidor: ${w.el} ${documento} pudo haberse registrado. Para no duplicar${w.lo}, no se puede registrar ${w.otro} hasta reintentar este envío.`;
};

/** `404` del reenvío: el documento existe, pero el usuario ya no lo ve (su sucursal). */
export const pendingCreateNoAccessMessage = (documento: PendingCreateDocument) => {
  const w = wordsFor(documento);
  return `${capitalize(w.el)} ${documento} se registró, pero ya no tienes acceso a ${w.el_pronombre}.`;
};

/** `201` del reenvío con el documento ya cancelado. */
export const pendingCreateCancelledMessage = (documento: PendingCreateDocument) => {
  const w = wordsFor(documento);
  return `${capitalize(w.el)} ${documento} se registró, pero después fue ${w.cancelado}.`;
};

/**
 * El primer envío de un alta con `Idempotency-Key` se quedó sin respuesta
 * legible (`isCreateOutcomeUnknown`: red, timeout o 5xx): qué pasó, en
 * español y nunca con el texto crudo de axios ("Network Error", "timeout of
 * 30000ms exceeded"), y que «Reintentar envío» no lo duplica (EC-1082).
 */
export const pendingCreateUnconfirmedMessage = (error: unknown, documento: PendingCreateDocument) => {
  const w = wordsFor(documento);
  const cause = requestFailureMessage(error) ?? SERVER_ERROR_MESSAGE;
  return `${cause} ${capitalize(w.el)} ${documento} pudo haberse registrado: usa «Reintentar envío», no ${w.lo} registra dos veces.`;
};

/** Códigos estables de `X-Error-Code` en las altas idempotentes (nucleo-erp#1767). */
type IdempotentCreateErrorCode =
  | "operacion_concurrente"
  | "idempotency_conflict"
  | "idempotency_key_invalid"
  | "idempotency_mismatch"
  | "registro_duplicado";

const ERROR_CODES: readonly IdempotentCreateErrorCode[] = [
  "operacion_concurrente",
  "idempotency_conflict",
  "idempotency_key_invalid",
  "idempotency_mismatch",
  "registro_duplicado",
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
const pendingCreateMismatchMessage = (documento: PendingCreateDocument) => {
  const w = wordsFor(documento);
  return `${w.este} ${documento} ya se registró con otros datos. Revisa el listado antes de registrar ${w.otro}.`;
};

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
 *   nada: `failed`;
 * - `registro_duplicado` (409): un índice único chocó dentro del alta, que se
 *   revirtió con su clave: `failed`, con el texto del backend (EC-1110). Antes
 *   caía en el respaldo por texto con el mismo resultado.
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
      return { kind: "resolved", message: conflictText(data) ?? pendingCreateDeletedMessage(documento) };
    case "idempotency_mismatch":
      return { kind: "resolved", message: idempotencyKeyText(data) ?? pendingCreateMismatchMessage(documento) };
    case "idempotency_key_invalid":
    case "registro_duplicado":
      return { kind: "failed" };
    case undefined:
      break;
  }

  // Respaldo sin `X-Error-Code`: la clasificación por el texto de antes de #1767.
  if (status === 409) {
    const text = conflictText(data);
    if (text === CONCURRENT_OPERATION_MESSAGE) return { kind: "pending", message: text };
    if (text && DELETED_SUFFIXES.some((suffix) => text.endsWith(suffix))) return { kind: "resolved", message: text };
    return { kind: "failed" };
  }
  if (status === 400) {
    const message = idempotencyKeyText(data);
    if (message) return { kind: "resolved", message };
  }
  return { kind: "failed" };
}
