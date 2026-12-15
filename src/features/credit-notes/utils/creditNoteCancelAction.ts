import type { QueryClient } from "@tanstack/react-query";
import { FINANCE_CANCELLED_FIELDS } from "@/src/features/finance-cancellation/utils/financeCancelAction";
import {
  mergeCachedRecord,
  patchCachedRowById,
  pickPresentFields,
  resultRecordId,
} from "@/src/utils/cachedRows";
import { cancelacionPendienteMessage } from "@/src/utils/cancelacionPendienteMessage";
import { drfFieldMessage } from "@/src/utils/firstDrfFieldMessage";
import { PrecheckError } from "@/src/hooks/useMutationLock";
import { cancelarNotaCredito } from "../services/actions";
import type { NotaCredito } from "../interfaces/credit-note.interface";

/**
 * Candado de la cancelación, ÚNICO por nota: lo comparten "Cancelar nota" y
 * "Cancelar CFDI ante el SAT" (mismo endpoint).
 */
export const cancelNotaCreditoMutationKey = (id: number) => ["cancelar-nota-credito", id] as const;

/**
 * `POST cancelar/` con la cancelación solicitada separada: un `400` con la llave
 * `cancelacion_pendiente` (`cancelacionPendienteMessage`, por la LLAVE, nunca
 * por el texto) es el resultado `requested`, no un error; cualquier otro fallo
 * se propaga. Como `postInvoiceCancel`.
 */
export const postNotaCreditoCancel = async (
  args: Parameters<typeof cancelarNotaCredito>[0],
): Promise<{ outcome: "posted"; nota: NotaCredito } | { outcome: "requested"; message: string }> => {
  try {
    return { outcome: "posted", nota: await cancelarNotaCredito(args) };
  } catch (error) {
    const message = cancelacionPendienteMessage(error);
    if (message) return { outcome: "requested", message };
    throw error;
  }
};

/**
 * El `400 {"motivo": ...}` de `cancelar/` (EC-950): el diálogo lo pinta bajo su
 * campo, así que no va en toast. Como `cancelInvoiceMotivoError`.
 */
export const cancelNotaCreditoMotivoError = (error: unknown): string | undefined =>
  error instanceof PrecheckError ? undefined : drfFieldMessage(error, "motivo");

/**
 * Los campos de estado que escribe una cancelación (EC-927): el estatus, quién,
 * cuándo y por qué (`FINANCE_CANCELLED_FIELDS`) y el estado de la cancelación
 * del CFDI ante el SAT (nucleo-erp#1885).
 */
const CREDIT_NOTE_CANCEL_STATUS_FIELDS = [
  ...FINANCE_CANCELLED_FIELDS,
  "cfdi_cancelado",
  "cfdi_cancelacion_solicitada",
  "cfdi_cancelacion_motivo",
  "cfdi_cancelacion_en_curso_desde",
] as const;

/**
 * Lo que una cancelación (de la nota o solo de su CFDI) escribe antes de releer
 * (EC-927): sus campos de estado, en cada variante del listado y en el detalle
 * en caché, para que un refetch fallido no deje ofreciendo la acción otra vez.
 * Nunca importes ni el resto de la respuesta: la fila conserva vendedor y
 * moneda, que la respuesta de `cancelar/` no trae. Best-effort: no lanza.
 */
export const applyCreditNoteCancelResult = async (queryClient: QueryClient, result: NotaCredito) => {
  const values = pickPresentFields<Record<(typeof CREDIT_NOTE_CANCEL_STATUS_FIELDS)[number], unknown>>(
    result,
    CREDIT_NOTE_CANCEL_STATUS_FIELDS,
  );
  const id = resultRecordId(result);
  if (id === null || Object.keys(values).length === 0) return;
  await Promise.all([
    patchCachedRowById<object>(queryClient, ["credit-notes"], id, (row) => ({ ...row, ...values })),
    mergeCachedRecord(queryClient, ["credit-note-detail", id], id, values),
  ]);
};
