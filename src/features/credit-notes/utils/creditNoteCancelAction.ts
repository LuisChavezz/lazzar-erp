import type { QueryClient } from "@tanstack/react-query";
import { writeCancelledRow } from "@/src/features/finance-cancellation/utils/financeCancelAction";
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
 * Lo que una cancelación escribe en las filas antes de releer (EC-927): el
 * estatus y quién, cuándo y por qué, en cada variante del listado. Nunca
 * importes ni el resto de la respuesta: la fila conserva vendedor y moneda, que
 * la respuesta de `cancelar/` no trae.
 */
export const applyCreditNoteCancelResult = (queryClient: QueryClient, result: NotaCredito) =>
  writeCancelledRow(queryClient, ["credit-notes"], result);
