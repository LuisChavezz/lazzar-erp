import { financeWriteBlock, type FinanceWriteState } from "@/src/utils/financeWrite";
import {
  SAT_CANCEL_MOTIVE_LOCKED_SINCE_OPENED_MESSAGE,
  getLockedSatCancelMotive,
  type SatCancelMotive,
} from "@/src/constants/satCancelMotives";
import {
  isInvoiceCfdiCancellationRequested,
  isInvoiceCfdiCancelled,
} from "@/src/features/invoicing/utils/invoiceCancellation";
import type { NotaCredito } from "../interfaces/credit-note.interface";
import {
  CREDIT_NOTE_CANCEL_BLOCKED_BY_PENDING_STAMP_MESSAGE,
  getCreditNoteCancelBlockReason,
  isCreditNoteStamped,
} from "./creditNoteStamping";

/**
 * Reglas de la cancelación de una nota de crédito ante el SAT (nucleo-erp#1885,
 * EC-1105). Los flags del CFDI se llaman igual que en la factura
 * (`cfdi_cancelado`, `cfdi_cancelacion_solicitada`, `cfdi_cancelacion_motivo`,
 * `cfdi_cancelacion_en_curso_desde`), así que las preguntas sobre ellos son las
 * de `invoiceCancellation` y el motivo fijo es `getLockedSatCancelMotive`,
 * compartido con facturas y REP. Lo que cambia es el documento: la nota no tiene
 * `activo` (se borra físicamente) y sus textos.
 */

/**
 * Los flags del CFDI que leen estas reglas; los traen el listado y el retrieve.
 * Opcionales: el diálogo puede abrirse solo con `{ id, folio }`, y un flag
 * desconocido nunca habilita una acción irreversible.
 */
type CreditNoteCfdiFlags = Partial<Pick<
  NotaCredito,
  | "cfdi_uuid"
  | "cfdi_pendiente"
  | "cfdi_cancelado"
  | "cfdi_cancelacion_solicitada"
  | "cfdi_cancelacion_motivo"
  | "cfdi_cancelacion_en_curso_desde"
>>;

const labelOf = (nota: { id: number; folio: string | null }) => nota.folio || `#${nota.id}`;

/** ¿El CFDI de egreso ya está cancelado ante el SAT? */
export const isCreditNoteCfdiCancelled = (nota: Pick<CreditNoteCfdiFlags, "cfdi_cancelado">): boolean =>
  isInvoiceCfdiCancelled(nota);

/**
 * ¿La cancelación del CFDI está SOLICITADA y esperando a que el receptor la
 * acepte? (`cfdi_cancelacion_solicitada` sin `cfdi_cancelado`).
 */
export const isCreditNoteCfdiCancellationRequested = (
  nota: Pick<CreditNoteCfdiFlags, "cfdi_cancelado" | "cfdi_cancelacion_solicitada">,
): boolean => isInvoiceCfdiCancellationRequested(nota);

/**
 * ¿`cancelar/` va a cancelar un CFDI VIGENTE ante el SAT? Timbrada y sin
 * `cfdi_cancelado`: es el caso en que el backend exige `motivo_sat` y el
 * diálogo muestra el selector. Con el CFDI ya cancelado el backend se salta el
 * SAT; sin timbrar no hay CFDI.
 */
export const willCreditNoteCancelReachSat = (
  nota: Pick<CreditNoteCfdiFlags, "cfdi_uuid" | "cfdi_cancelado">,
): boolean => isCreditNoteStamped(nota) && !isCreditNoteCfdiCancelled(nota);

/**
 * Motivo SAT FIJO (`getLockedSatCancelMotive`), o `null` si se puede elegir:
 * con la cancelación solicitada o con un intento en curso o sin respuesta
 * (`cfdi_cancelacion_en_curso_desde`). El backend rechaza otro con
 * `400 {"motivo_sat"}`.
 */
export const getCreditNoteLockedSatCancelMotive = (
  nota: Pick<
    CreditNoteCfdiFlags,
    "cfdi_cancelacion_solicitada" | "cfdi_cancelacion_motivo" | "cfdi_cancelacion_en_curso_desde"
  >,
): SatCancelMotive | null =>
  getLockedSatCancelMotive({
    requested: nota.cfdi_cancelacion_solicitada,
    motive: nota.cfdi_cancelacion_motivo,
    inFlightSince: nota.cfdi_cancelacion_en_curso_desde,
  });

/**
 * El motivo SAT de un diálogo de cancelación, a partir de la nota mostrada y lo
 * elegido en el selector (`null` sin elegir):
 * - `reachesSat`: la llamada cancela un CFDI vigente y lleva `motivo_sat`.
 * - `locked`: el motivo fijo, que gana sobre lo elegido (el selector lo muestra
 *   bloqueado).
 * - `toSend`: lo que viaja en `motivo_sat` (`null` si no va al SAT).
 * - `missing`: va al SAT y no hay motivo: el diálogo no confirma.
 */
export const resolveCreditNoteCancelMotivoSat = (
  nota: Pick<
    CreditNoteCfdiFlags,
    | "cfdi_uuid"
    | "cfdi_cancelado"
    | "cfdi_cancelacion_solicitada"
    | "cfdi_cancelacion_motivo"
    | "cfdi_cancelacion_en_curso_desde"
  >,
  chosen: SatCancelMotive | null,
): { reachesSat: boolean; locked: SatCancelMotive | null; toSend: SatCancelMotive | null; missing: boolean } => {
  const reachesSat = willCreditNoteCancelReachSat(nota);
  const locked = getCreditNoteLockedSatCancelMotive(nota);
  const effective = locked ?? chosen;
  return {
    reachesSat,
    locked,
    toSend: reachesSat ? effective : null,
    missing: reachesSat && effective === null,
  };
};

// ── "Cancelar nota" ──────────────────────────────────────────────────────────

/**
 * ¿Se ofrece "Cancelar nota"? Sobre `Borrador` y `Emitida`; una `Cancelada` no
 * (su CFDI vigente, si lo tiene, va por "Cancelar CFDI ante el SAT").
 */
export const isCreditNoteCancellable = (nota: Pick<NotaCredito, "estatus">): boolean =>
  nota.estatus !== "Cancelada";

/** Aviso del diálogo: timbrada y con el CFDI vigente, `cancelar/` llama primero al SAT. */
export const CREDIT_NOTE_CANCEL_SAT_FIRST_MESSAGE =
  "Primero se cancelará su CFDI de egreso ante el SAT con el motivo que elijas. Si el SAT no lo cancela, la nota no cambia.";

/** Aviso del diálogo: el SAT ya canceló el CFDI, falta la parte del ERP. */
export const CREDIT_NOTE_CANCEL_ERP_ONLY_MESSAGE =
  "Su CFDI de egreso ya está cancelado ante el SAT; solo falta cancelar la nota en el ERP.";

/** Aviso del diálogo con la cancelación ya solicitada: confirmar vuelve a consultar al SAT. */
export const CREDIT_NOTE_CANCEL_ALREADY_REQUESTED_MESSAGE =
  "La cancelación de su CFDI ya se solicitó y está pendiente de que el receptor la acepte. Si confirmas, se volverá a consultar al SAT: la nota solo se cancelará si el receptor ya la aceptó.";

/**
 * El ÚNICO aviso del diálogo sobre el CFDI, o `null` sin CFDI: ya cancelado
 * ante el SAT (solo falta el ERP), con la cancelación ya solicitada o vigente
 * (primero el SAT). Como `getInvoiceCancelCfdiNotice`.
 */
export const getCreditNoteCancelCfdiNotice = (
  nota: Pick<CreditNoteCfdiFlags, "cfdi_uuid" | "cfdi_cancelado" | "cfdi_cancelacion_solicitada">,
): string | null => {
  if (!isCreditNoteStamped(nota)) return null;
  if (isCreditNoteCfdiCancelled(nota)) return CREDIT_NOTE_CANCEL_ERP_ONLY_MESSAGE;
  return isCreditNoteCfdiCancellationRequested(nota)
    ? CREDIT_NOTE_CANCEL_ALREADY_REQUESTED_MESSAGE
    : CREDIT_NOTE_CANCEL_SAT_FIRST_MESSAGE;
};

/** Aviso de reconfirmación: la nota se timbró después de abrir el diálogo. */
export const CREDIT_NOTE_STAMPED_SINCE_OPENED_MESSAGE =
  "La nota se timbró después de abrir este diálogo. Revisa el aviso y confirma de nuevo.";

/** Aviso de reconfirmación: la cancelación se solicitó después de abrir el diálogo. */
export const CREDIT_NOTE_REQUESTED_SINCE_OPENED_MESSAGE =
  "La cancelación del CFDI se solicitó después de abrir este diálogo. Revisa el aviso y confirma de nuevo.";

/**
 * Aviso de reconfirmación cuando el diálogo se abrió sin conocer el CFDI de la
 * nota (solo `{ id, folio }`): no se puede decir qué cambió.
 */
export const CREDIT_NOTE_CFDI_STATE_UPDATED_MESSAGE =
  "Se actualizó el estado del CFDI de la nota. Revisa el aviso y confirma de nuevo.";

/**
 * Qué decir cuando el precheck pide confirmar de nuevo, según lo que cambió
 * entre la nota mostrada (`shown`) y la fresca: sin flags del CFDI en la
 * mostrada, un aviso neutro; si no, el CFDI que ahora está vigente, la
 * cancelación que ahora está solicitada o, si no, el motivo que quedó fijo.
 */
export const creditNoteCancelReconfirmNotice = (
  shown: Pick<CreditNoteCfdiFlags, "cfdi_uuid" | "cfdi_cancelado" | "cfdi_cancelacion_solicitada">,
  fresh: Pick<CreditNoteCfdiFlags, "cfdi_uuid" | "cfdi_cancelado" | "cfdi_cancelacion_solicitada">,
): string => {
  if (shown.cfdi_uuid === undefined) return CREDIT_NOTE_CFDI_STATE_UPDATED_MESSAGE;
  if (!willCreditNoteCancelReachSat(shown) && willCreditNoteCancelReachSat(fresh)) {
    return CREDIT_NOTE_STAMPED_SINCE_OPENED_MESSAGE;
  }
  if (!isCreditNoteCfdiCancellationRequested(shown) && isCreditNoteCfdiCancellationRequested(fresh)) {
    return CREDIT_NOTE_REQUESTED_SINCE_OPENED_MESSAGE;
  }
  return SAT_CANCEL_MOTIVE_LOCKED_SINCE_OPENED_MESSAGE;
};

/**
 * Por qué el retrieve fresco ya no deja cancelar la nota (el precheck de
 * `useCancelNotaCredito` no hace el POST).
 */
export const creditNoteNotCancellableMessage = (
  nota: Pick<NotaCredito, "id" | "folio" | "estatus"> & Pick<CreditNoteCfdiFlags, "cfdi_uuid" | "cfdi_pendiente" | "cfdi_cancelado">,
): string => {
  const label = labelOf(nota);
  if (nota.estatus === "Cancelada") {
    return isCancelledCreditNoteCfdiCancellable(nota)
      ? `La nota ${label} ya estaba cancelada, pero su CFDI sigue vigente ante el SAT: usa "${CANCEL_CANCELLED_CREDIT_NOTE_CFDI_LABEL}".`
      : `La nota ${label} ya estaba cancelada; no se guardó el motivo.`;
  }
  return getCreditNoteCancelBlockReason(nota) ?? `La nota ${label} ya no puede cancelarse.`;
};

// ── CFDI vigente de una nota ya Cancelada ────────────────────────────────────

/** Etiqueta de la acción en el menú del listado y en el detalle. */
export const CANCEL_CANCELLED_CREDIT_NOTE_CFDI_LABEL = "Cancelar CFDI ante el SAT";

/**
 * ¿Se MUESTRA "Cancelar CFDI ante el SAT"? Una nota `Cancelada` en el ERP con
 * `cfdi_uuid` y el CFDI sin cancelar (`cfdi_cancelado === false` explícito:
 * ante la duda no se ofrece una acción irreversible). Son las notas canceladas
 * antes de nucleo-erp#1885, o conciliadas después de cancelarlas: para ellas
 * `cancelar/` solo cancela el CFDI ante el SAT, sin tocar CxC ni póliza.
 * Nunca coincide con `isCreditNoteCancellable`. Incluye la cancelación ya
 * solicitada: volver a pedirla consulta al SAT si el receptor ya la aceptó.
 */
export const isCancelledCreditNoteCfdiOffered = (
  nota: Pick<NotaCredito, "estatus"> & Pick<CreditNoteCfdiFlags, "cfdi_uuid" | "cfdi_cancelado">,
): boolean =>
  nota.estatus === "Cancelada" && isCreditNoteStamped(nota) && nota.cfdi_cancelado === false;

/**
 * ¿Se puede ejecutar? `isCancelledCreditNoteCfdiOffered` sin timbrado sin
 * confirmar (`cfdi_pendiente === false` explícito): el backend lo rechaza.
 */
export const isCancelledCreditNoteCfdiCancellable = (
  nota: Pick<NotaCredito, "estatus"> & Pick<CreditNoteCfdiFlags, "cfdi_uuid" | "cfdi_cancelado" | "cfdi_pendiente">,
): boolean => isCancelledCreditNoteCfdiOffered(nota) && nota.cfdi_pendiente === false;

/**
 * ¿"Cancelar CFDI ante el SAT" se muestra BLOQUEADO, y por qué? Primero la
 * escritura de Finanzas (`financeWriteBlock`: mientras la sesión carga se
 * bloquea SIN motivo, para no decirle "No tienes permiso…" a quien sí lo
 * tiene), luego el timbrado sin confirmar. Solo tiene sentido si
 * `isCancelledCreditNoteCfdiOffered`.
 */
export const getCancelledCreditNoteCfdiBlock = (
  nota: Pick<CreditNoteCfdiFlags, "cfdi_pendiente">,
  write: FinanceWriteState,
  permissionReason: string,
): { blocked: boolean; reason: string | null } => {
  const writeBlock = financeWriteBlock(write, permissionReason);
  if (writeBlock.disabled) return { blocked: true, reason: writeBlock.description ?? null };
  return nota.cfdi_pendiente === true
    ? { blocked: true, reason: CREDIT_NOTE_CANCEL_BLOCKED_BY_PENDING_STAMP_MESSAGE }
    : { blocked: false, reason: null };
};

/**
 * Por qué el retrieve fresco ya no deja cancelar el CFDI de esa nota (el
 * precheck de `useCancelCancelledNotaCreditoCfdi` no hace el POST).
 */
export const cancelledCreditNoteCfdiNotCancellableMessage = (
  nota: Pick<NotaCredito, "id" | "folio" | "estatus"> & Pick<CreditNoteCfdiFlags, "cfdi_uuid" | "cfdi_cancelado" | "cfdi_pendiente">,
): string => {
  const label = labelOf(nota);
  if (isCreditNoteCfdiCancelled(nota)) {
    return `El CFDI de la nota ${label} ya estaba cancelado ante el SAT.`;
  }
  if (nota.cfdi_pendiente === true) return CREDIT_NOTE_CANCEL_BLOCKED_BY_PENDING_STAMP_MESSAGE;
  if (!isCreditNoteStamped(nota)) return `La nota ${label} no tiene un CFDI timbrado.`;
  return `La nota ${label} ya no está cancelada en el ERP; recarga para ver su estado.`;
};

/** Aviso del diálogo con la cancelación ya solicitada: confirmar vuelve a consultar al SAT. */
export const CANCELLED_CREDIT_NOTE_CFDI_ALREADY_REQUESTED_MESSAGE =
  "La cancelación del CFDI ya se solicitó y está pendiente de que el receptor la acepte. Si confirmas, se volverá a consultar al SAT si ya la aceptó.";

/** Corte sin respuesta al cancelar SOLO el CFDI: solo el CFDI pudo cambiar. */
export const CANCELLED_CREDIT_NOTE_CFDI_CANCEL_UNCONFIRMED_MESSAGE =
  "No se pudo confirmar la cancelación del CFDI: el servidor no respondió a tiempo. Su CFDI pudo quedar cancelado ante el SAT; revisa el detalle de la nota antes de reintentar.";

// ── Estado del CFDI en el detalle ────────────────────────────────────────────

/** Estado del CFDI cuando el SAT ya lo canceló. */
export const CREDIT_NOTE_CFDI_CANCELLED_LABEL = "Cancelado ante el SAT";

/** Nota del detalle: CFDI cancelado ante el SAT pero la nota sigue `Emitida`. */
export const CREDIT_NOTE_CFDI_CANCELLED_ERP_PENDING_MESSAGE =
  "La nota sigue Emitida: falta cancelarla en el ERP.";

/** Estado del CFDI con la cancelación solicitada. */
export const CREDIT_NOTE_CFDI_CANCELLATION_REQUESTED_LABEL = "Cancelación pendiente de aceptar";

/** Explicación de ese estado. */
export const CREDIT_NOTE_CFDI_CANCELLATION_REQUESTED_HINT =
  "Se solicitó cancelar el CFDI ante el SAT; falta que el receptor la acepte.";

/** Estado del CFDI de una nota `Cancelada` cuyo CFDI sigue vigente. */
export const CREDIT_NOTE_CFDI_VALID_LABEL = "Vigente ante el SAT";

/** Nota del detalle para ese caso. */
export const CREDIT_NOTE_CFDI_VALID_AFTER_ERP_CANCEL_MESSAGE =
  "La nota se canceló en el ERP, pero su CFDI no se canceló ante el SAT.";

/**
 * Estado de la cancelación del CFDI para el detalle, o `null` si no hay nada
 * que decir (sin CFDI, o timbrada y vigente en una nota no cancelada).
 */
export const getCreditNoteCfdiCancellationStatus = (
  nota: Pick<NotaCredito, "estatus"> &
    Pick<CreditNoteCfdiFlags, "cfdi_uuid" | "cfdi_cancelado" | "cfdi_cancelacion_solicitada">,
): { label: string; hint: string | null; tone: "cancelled" | "pending" | "valid" } | null => {
  if (!isCreditNoteStamped(nota)) return null;
  if (isCreditNoteCfdiCancelled(nota)) {
    return {
      label: CREDIT_NOTE_CFDI_CANCELLED_LABEL,
      hint: nota.estatus === "Cancelada" ? null : CREDIT_NOTE_CFDI_CANCELLED_ERP_PENDING_MESSAGE,
      tone: "cancelled",
    };
  }
  if (isCreditNoteCfdiCancellationRequested(nota)) {
    return {
      label: CREDIT_NOTE_CFDI_CANCELLATION_REQUESTED_LABEL,
      hint: CREDIT_NOTE_CFDI_CANCELLATION_REQUESTED_HINT,
      tone: "pending",
    };
  }
  if (nota.estatus === "Cancelada" && nota.cfdi_cancelado === false) {
    return {
      label: CREDIT_NOTE_CFDI_VALID_LABEL,
      hint: CREDIT_NOTE_CFDI_VALID_AFTER_ERP_CANCEL_MESSAGE,
      tone: "valid",
    };
  }
  return null;
};
