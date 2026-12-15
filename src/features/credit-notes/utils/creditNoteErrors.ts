import { AxiosError } from "axios";
import { isNonJsonResponseError } from "@/src/utils/assertJsonResponse";
import { PrecheckError } from "@/src/hooks/useMutationLock";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { forbiddenDetailMessage, isForbiddenError } from "@/src/utils/drfWriteErrors";
import { drfFieldMessage, firstDrfFieldMessage } from "@/src/utils/firstDrfFieldMessage";
import { firstDrfMessage } from "@/src/utils/firstDrfMessage";
import type { NotaCredito, NotaCreditoEstatus } from "../interfaces/credit-note.interface";

/**
 * ¿El backend NO confirmó el resultado? Sin respuesta (red, timeout, o un 504
 * de la plataforma sin cabeceras CORS) o con un 5xx. Emitir y timbrar llaman a
 * Facturama: en estos casos el CFDI pudo generarse aunque la respuesta se
 * perdiera, así que no se puede decir "no se guardó nada". El cuerpo de estas
 * respuestas no es del backend (p. ej. la página de error de Vercel) y nunca
 * se muestra. Un 200 que no es JSON (`isNonJsonResponseError`, EC-1104) tampoco
 * confirma nada.
 */
export const isUnconfirmedFailure = (error: unknown): boolean =>
  error instanceof AxiosError &&
  (!error.response || error.response.status >= 500 || isNonJsonResponseError(error));

/**
 * ¿Es un rechazo esperado? El precheck que detuvo la acción o un 4xx del
 * backend: ya se le avisa al usuario y no es un fallo del sistema, así que no
 * va a la consola.
 */
export const isExpectedError = (error: unknown): boolean =>
  error instanceof PrecheckError ||
  (error instanceof AxiosError &&
    error.response !== undefined &&
    error.response.status >= 400 &&
    error.response.status < 500);

/** Registra en consola solo los fallos inesperados (5xx, red, bugs). */
export const logUnexpectedError = (error: unknown) => {
  if (!isExpectedError(error)) console.error(error);
};

/** Timbrado sin confirmar: el backend pudo dejar la nota `cfdi_pendiente`. */
export const CREDIT_NOTE_STAMP_UNCONFIRMED_MESSAGE =
  "No se pudo confirmar el timbrado: el servidor no respondió a tiempo. Revisa el detalle de la nota antes de reintentar; si quedó pendiente de confirmación, concílialo con \"Conciliar con Facturama\".";

/** Emisión sin confirmar: pudo emitirse y timbrarse aunque se perdiera la respuesta. */
export const CREDIT_NOTE_EMIT_UNCONFIRMED_MESSAGE =
  "No se pudo confirmar la emisión: el servidor no respondió a tiempo. Revisa el listado antes de reintentar; la nota pudo emitirse y timbrarse.";

/**
 * Nota que una emisión dejó guardada aunque falló, tal como la reporta el
 * `400` del backend: `nota_credito: {id, estatus}` (nucleo-erp #724/#732/#848),
 * junto a `cfdi` o a otra llave (`poliza`, `configuracion_contable`,
 * `cuenta_contable`, `factura`, `estatus`). Solo ese par dice con certeza en qué
 * quedó; NO trae `cfdi_uuid` ni `cfdi_pendiente` (para eso, la nota fresca):
 *
 * - `Cancelada`: un alta `Emitida` (`POST`) que Facturama rechazó o que otra
 *   petición cambió antes del timbre (#751). La nota se canceló y la cuenta por
 *   cobrar quedó como estaba.
 * - `Borrador`: la emisión de un borrador (`PATCH`) por las mismas causas.
 *   Volvió a borrador y la cuenta por cobrar quedó como estaba.
 * - `Emitida`: la nota quedó emitida y aplicada. O Facturama no confirmó
 *   (`cfdi_pendiente`), o se timbró y falló algo después (la póliza, #749).
 */
export interface StampFailedNota {
  id: number;
  estatus: NotaCreditoEstatus;
}

const NOTA_CREDITO_ESTATUSES: readonly NotaCreditoEstatus[] = ["Borrador", "Emitida", "Cancelada"];

/**
 * Lee `nota_credito` del cuerpo de un `400`, o `undefined` si falta o no tiene
 * la forma esperada. DRF convierte en texto cada valor de un `ValidationError`
 * anidado, así que `id` llega como `"15"`: se acepta string o número y se
 * normaliza con `Number()`. Un `estatus` desconocido se descarta: no se adivina
 * qué quedó.
 */
export const readStampFailedNota = (value: unknown): StampFailedNota | undefined => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const rawId = record.id;
  const id =
    typeof rawId === "number" || (typeof rawId === "string" && rawId.trim() !== "")
      ? Number(rawId)
      : NaN;
  const estatus = firstDrfMessage(record.estatus);
  if (!Number.isSafeInteger(id) || id <= 0) return undefined;
  if (!NOTA_CREDITO_ESTATUSES.includes(estatus as NotaCreditoEstatus)) return undefined;
  return { id, estatus: estatus as NotaCreditoEstatus };
};

/**
 * Timbrado fallido SIN `nota_credito` (o con uno que no corresponde al camino).
 * Normalmente no se guardó nada —el CFDI se valida dentro de la misma
 * transacción que aplica la nota—, pero el backend tiene caminos que responden
 * así con la nota ya emitida (la póliza o una carrera tras timbrar). No se
 * afirma nada: se pide revisar el listado.
 */
const STAMP_FAILED_UNKNOWN_COPY = {
  // En el alta el envío queda pendiente (EC-1110): «Reintentar envío» lleva la
  // misma `Idempotency-Key` y no la registra dos veces.
  alta: "Falló el timbrado y no se pudo confirmar si la nota quedó registrada. Usa «Reintentar envío»: no la registra dos veces.",
  emision:
    "Falló el timbrado y no se pudo confirmar en qué estado quedó la nota. Revisa el listado antes de volver a intentarlo.",
} as const;

export const creditNoteStampFailedMessage = (
  camino: keyof typeof STAMP_FAILED_UNKNOWN_COPY,
  detail: string,
): string => `${STAMP_FAILED_UNKNOWN_COPY[camino]} Motivo: ${detail}`;

/**
 * Por qué una emisión no llegó a timbrarse y el backend revirtió la nota
 * (`nota_credito` con `Cancelada` o `Borrador`):
 * - `facturama`: Facturama rechazó el CFDI (el `400` trae `cfdi`).
 * - `otra`: otra petición cambió la nota o su factura entre la emisión y el
 *   timbre (nucleo-erp #751, `factura` o `estatus`).
 */
export type CreditNoteRevertCause = "facturama" | "otra";

/** La causa a partir del error normalizado: `cfdi` es el rechazo de Facturama. */
export const creditNoteRevertCause = (stampFailed: boolean | undefined): CreditNoteRevertCause =>
  stampFailed ? "facturama" : "otra";

/** Arranque de cada aviso de reversión, según la causa. */
const REVERT_LEAD: Record<CreditNoteRevertCause, string> = {
  facturama: "Facturama rechazó el timbrado",
  otra: "No se pudo timbrar",
};

/** Alta `Emitida` revertida: la nota quedó `Cancelada` y se registra una nueva al reenviar. */
export const creditNoteCreateRevertedMessage = (
  cause: CreditNoteRevertCause,
  label: string,
  detail: string,
): string =>
  `${REVERT_LEAD[cause]}: la nota ${label} quedó ${cause === "facturama" ? "cancelada" : "registrada como cancelada"} y el saldo por cobrar de la factura no cambió. Corrige los datos y vuelve a emitirla; se registrará una nota nueva. Motivo: ${detail}`;

/** Emisión de un borrador revertida: la nota sigue en `Borrador` (aviso breve). */
export const creditNoteEmitRevertedMessage = (cause: CreditNoteRevertCause, label: string): string =>
  `${REVERT_LEAD[cause]}: la nota ${label} sigue en borrador y el saldo por cobrar no cambió. El motivo está en su detalle.`;

/** Motivo de la reversión, en el detalle del borrador que se abre tras ella. */
export const creditNoteEmitRevertedDetail = (cause: CreditNoteRevertCause, detail: string): string =>
  `${REVERT_LEAD[cause]} y la nota sigue en borrador; el saldo por cobrar no cambió. Motivo: ${detail}`;

/** Emisión de un borrador que el backend reporta `Cancelada` (otra operación la canceló). */
export const creditNoteEmitCancelledMessage = (label: string, detail: string): string =>
  `No se pudo emitir: la nota ${label} quedó cancelada. Revisa el listado. Motivo: ${detail}`;

/**
 * Estado del timbre de una nota que la emisión dejó `Emitida`, leído de la nota
 * FRESCA (`fetchFreshNotaCredito`): el `400` solo trae `nota_credito: {id,
 * estatus}`, no `cfdi_uuid` ni `cfdi_pendiente`.
 */
export type EmittedNotaCreditoState = Pick<
  NotaCredito,
  "estatus" | "cfdi_uuid" | "cfdi_pendiente"
>;

/**
 * De dónde viene la emisión fallida, para decir qué NO repetir:
 * - `alta`: el formulario de nueva nota. Capturarla otra vez crearía una nota
 *   más y rebajaría el saldo otra vez.
 * - `emision`: "Emitir" sobre un borrador que ya existía. No se capturó nada;
 *   lo que no hay que hacer es volver a emitirla ni registrar una sustituta.
 */
export type EmitFailureFlow = "alta" | "emision";

/** Qué NO repetir en cada flujo (ver `EmitFailureFlow`). */
const NO_REPETIR: Record<EmitFailureFlow, string> = {
  alta: "No la captures de nuevo",
  emision: "No vuelvas a emitirla ni registres una nota sustituta",
};

/**
 * Qué decir de una nota que la emisión dejó `Emitida` y ya descontó su total
 * del saldo por cobrar, según su nota fresca. `kind`:
 *
 * - `pending`: Facturama no confirmó (`cfdi_pendiente`); el mismo aviso de
 *   siempre (`creditNoteStampPendingMessage`).
 * - `emitted`: timbrada (`cfdi_uuid`) o emitida sin CFDI; el error llegó
 *   DESPUÉS (p. ej. la póliza, #749). No se reintenta: la nota existe.
 * - `unknown`: no se pudo consultar la nota (`null`) o ya no está `Emitida`. Se
 *   pide revisar el listado.
 *
 * En los tres casos repetir la operación rebajaría el saldo otra vez; el aviso
 * dice qué no repetir según el flujo (`EmitFailureFlow`).
 */
export const describeEmittedNotaCredito = (
  flow: EmitFailureFlow,
  label: string,
  detail: string,
  actual: EmittedNotaCreditoState | null,
): { kind: "pending" | "emitted" | "unknown"; message: string } => {
  const noRepetir = NO_REPETIR[flow];
  if (!actual || actual.estatus !== "Emitida") {
    return {
      kind: "unknown",
      message: `La nota ${label} quedó emitida y descontó su total del saldo por cobrar, pero no se pudo confirmar el estado de su timbrado. Revisa su detalle en el listado; ${noRepetir.charAt(0).toLowerCase()}${noRepetir.slice(1)}. Motivo: ${detail}`,
    };
  }
  if (actual.cfdi_pendiente === true && !actual.cfdi_uuid) {
    return { kind: "pending", message: creditNoteStampPendingMessage(label, detail) };
  }
  if (actual.cfdi_uuid) {
    return {
      kind: "emitted",
      message: `La nota ${label} se emitió, se timbró (UUID ${actual.cfdi_uuid}) y descontó su total del saldo por cobrar, pero el servidor reportó un error después del timbre. ${noRepetir}. Motivo: ${detail}`,
    };
  }
  return {
    kind: "emitted",
    message: `La nota ${label} quedó emitida sin CFDI y descontó su total del saldo por cobrar. ${noRepetir}; revisa su detalle. Motivo: ${detail}`,
  };
};

/**
 * Emisión que Facturama no confirmó: la nota quedó `Emitida` y aplicada con el
 * timbrado pendiente (`cfdi_pendiente`, confirmado en la nota fresca).
 * `timbrar/` la rechaza mientras siga así, así que no se ofrece reintentar: se
 * concilia desde su detalle (EC-709). Sin `detail` (el `201` de un reenvío con
 * la nota aún pendiente, EC-1110: no trae el motivo) no se agrega "Motivo:".
 */
export const creditNoteStampPendingMessage = (label: string, detail?: string): string =>
  `La nota ${label} se emitió y descontó su total del saldo por cobrar, pero Facturama no confirmó el timbrado: quedó pendiente de confirmación. No vuelvas a emitirla: ábrela desde el listado de notas de crédito y usa "Conciliar con Facturama" en su detalle.${detail ? ` Motivo: ${detail}` : ""}`;

/**
 * Duración del toast de un timbrado fallido al emitir: el mensaje ronda los 300
 * caracteres con el motivo de Facturama, y los 4 s por defecto del
 * `<Toaster>` no alcanzan para leerlo.
 */
export const STAMP_FAILED_TOAST_DURATION_MS = 20_000;

/**
 * Alta `Emitida` sin confirmación del backend (sin respuesta, timeout, 5xx) o
 * con un `409` de concurrencia, que también puede salir del timbrado, DESPUÉS
 * de guardar. No se afirma qué quedó registrado: el envío queda pendiente de
 * «Reintentar envío» con la misma `Idempotency-Key` (EC-1110).
 */
export const CREDIT_NOTE_CREATE_UNCONFIRMED_MESSAGE =
  "No se pudo confirmar el resultado de la emisión: la nota pudo quedar registrada. Usa «Reintentar envío»: no la registra dos veces.";

/**
 * Reenvío del alta (EC-1110) que encontró la nota `Cancelada` sin el motivo: el
 * `201` del reenvío trae la nota en su estado actual, no el `cfdi` del rechazo
 * (el motivo solo llega en la respuesta del primer envío). La nota no movió el
 * saldo y el siguiente envío registra una nota nueva.
 */
export const CREDIT_NOTE_REJECTED_REPLAY_MESSAGE =
  "Facturama rechazó el timbrado; el saldo no cambió. Corrige y vuelve a emitir.";

/**
 * El alta respondió `201` con la nota `Cancelada` (EC-1110). Solo pasa en un
 * reenvío con la misma `Idempotency-Key` tras un rechazo de Facturama: el
 * backend guarda la clave con `201` antes de timbrar y el reenvío responde la
 * nota como está. El envío la convierte en este error para que la nota se lea
 * por su `estatus` y no por el código HTTP: igual que el `400` del rechazo, el
 * formulario sigue editable y el siguiente envío lleva una clave nueva.
 */
export class CreditNoteCreateRejectedError extends Error {
  constructor(readonly nota: NotaCredito) {
    super(CREDIT_NOTE_REJECTED_REPLAY_MESSAGE);
    this.name = "CreditNoteCreateRejectedError";
  }
}

/** Salida de una nota emitida cuyo desglose no cuadra: sus importes ya no se editan (#615). */
export const CREDIT_NOTE_STAMP_BREAKDOWN_FIX = "Cancela la nota y emite una nueva.";

/**
 * Mensaje de un fallo de `timbrar/`, igual que `stampInvoiceErrorMessage`: el
 * motivo del backend tal cual bajo `cfdi` o `estatus`, luego cualquier campo, y
 * al final el extractor genérico. Un fallo sin confirmar no muestra el cuerpo.
 *
 * `total` es el desglose que no cuadra (nucleo-erp#1549): en `timbrar/` es la
 * única regla con esa llave. Llega como lista (`{"total": ["..."]}`) o como
 * texto (`{"total": "..."}`, la vista lo lanza fuera del serializer); las dos
 * se leen, y se agrega la salida.
 */
export const stampNotaCreditoErrorMessage = (error: unknown): string => {
  if (error instanceof PrecheckError) return error.message;
  if (isUnconfirmedFailure(error)) return CREDIT_NOTE_STAMP_UNCONFIRMED_MESSAGE;
  const breakdown = drfFieldMessage(error, "cfdi") ? undefined : drfFieldMessage(error, "total");
  if (breakdown) return `${breakdown} ${CREDIT_NOTE_STAMP_BREAKDOWN_FIX}`;
  return (
    drfFieldMessage(error, "cfdi") ??
    drfFieldMessage(error, "estatus") ??
    firstDrfFieldMessage(error) ??
    extractErrorMessage(error, "No se pudo timbrar la nota de crédito.")
  );
};

/** Conciliación sin confirmar: el backend pudo traer el timbre o liberarlo. */
export const CREDIT_NOTE_RECONCILE_UNCONFIRMED_MESSAGE =
  "No se pudo confirmar la conciliación: el servidor no respondió a tiempo. Revisa el detalle de la nota antes de reintentar.";

/**
 * Mensaje de un fallo de `conciliar-cfdi/` (EC-709), como
 * `stampNotaCreditoErrorMessage`: el motivo del backend tal cual bajo `cfdi`
 * (no hay pendiente, timbrado muy reciente, Facturama no respondió, varios
 * CFDIs iguales…), luego cualquier campo y al final el extractor genérico
 * (403, 404). Un fallo sin confirmar no muestra el cuerpo.
 */
export const reconcileNotaCreditoCfdiErrorMessage = (error: unknown): string => {
  if (error instanceof PrecheckError) return error.message;
  if (isUnconfirmedFailure(error)) return CREDIT_NOTE_RECONCILE_UNCONFIRMED_MESSAGE;
  return (
    drfFieldMessage(error, "cfdi") ??
    firstDrfFieldMessage(error) ??
    extractErrorMessage(error, "No se pudo conciliar el timbrado con Facturama.")
  );
};

/**
 * Cancelación sin confirmar: pudo aplicarse (nota Cancelada y saldo devuelto) y,
 * si estaba timbrada, su CFDI pudo cancelarse ante el SAT.
 */
export const CREDIT_NOTE_CANCEL_UNCONFIRMED_MESSAGE =
  "No se pudo confirmar la cancelación: el servidor no respondió a tiempo. Revisa el estatus de la nota antes de reintentar; pudo quedar cancelada, y su CFDI ante el SAT.";

/**
 * Mensaje de un fallo de `cancelar/` (EC-761), en el orden de
 * `cancelInvoiceErrorMessage`. Un `403` solo muestra su motivo
 * (`forbiddenDetailMessage`, sin `E-FIN-FACTURAS`) o el respaldo, nunca un
 * campo, como `handleDrfWriteError`. Un fallo sin confirmar (red, timeout,
 * 5xx) no muestra el cuerpo: la cancelación pudo aplicarse
 * (`unconfirmedMessage`; el de cancelar solo el CFDI lo cambia). Si no, el
 * motivo del backend tal cual (DRF lo manda como lista o como texto y
 * `drfFieldMessage` lee las dos formas): bajo `cfdi` (timbrado sin confirmar,
 * el SAT o Facturama no cancelaron el CFDI o no respondieron, otra cancelación
 * en curso), bajo `motivo_sat` (falta, no es del catálogo o no es el ya fijado,
 * nucleo-erp#1885) o bajo `estatus` (ya cancelada); luego cualquier otro campo
 * (`poliza`) o el `detail` (`404`, `409`) y al final el respaldo genérico. El
 * `400` de `cancelacion_pendiente` no llega aquí: el hook lo separa antes.
 */
export const cancelNotaCreditoErrorMessage = (
  error: unknown,
  unconfirmedMessage: string = CREDIT_NOTE_CANCEL_UNCONFIRMED_MESSAGE,
): string => {
  const fallback = "Error al cancelar la nota de crédito";
  if (error instanceof PrecheckError) return error.message;
  if (isForbiddenError(error)) return forbiddenDetailMessage(error) ?? fallback;
  if (isUnconfirmedFailure(error)) return unconfirmedMessage;
  return (
    drfFieldMessage(error, "cfdi") ??
    drfFieldMessage(error, "motivo_sat") ??
    drfFieldMessage(error, "estatus") ??
    firstDrfFieldMessage(error) ??
    extractErrorMessage(error, fallback)
  );
};
