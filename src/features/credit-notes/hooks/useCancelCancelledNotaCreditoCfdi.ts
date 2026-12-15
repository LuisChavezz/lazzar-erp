import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { toastWarning } from "@/src/utils/toastWarning";
import { useMutationLock } from "@/src/hooks/useMutationLock";
import {
  isSatCancelMotiveLockedElsewhere,
  type SatCancelMotive,
} from "@/src/constants/satCancelMotives";
import type { NotaCredito } from "../interfaces/credit-note.interface";
import {
  CANCELLED_CREDIT_NOTE_CFDI_CANCEL_UNCONFIRMED_MESSAGE,
  cancelledCreditNoteCfdiNotCancellableMessage,
  getCreditNoteLockedSatCancelMotive,
  isCancelledCreditNoteCfdiCancellable,
  isCreditNoteCfdiCancellationRequested,
  isCreditNoteCfdiCancelled,
} from "../utils/creditNoteCancellation";
import { cancelNotaCreditoErrorMessage } from "../utils/creditNoteErrors";
import {
  applyCreditNoteCancelResult,
  cancelNotaCreditoMotivoError,
  cancelNotaCreditoMutationKey,
  postNotaCreditoCancel,
} from "../utils/creditNoteCancelAction";
import { fetchFreshNotaCredito } from "./fetchFreshNotaCredito";
import { invalidateCreditNoteQueries } from "./invalidateCreditNoteQueries";

/**
 * Resultado de cancelar el CFDI de una nota ya `Cancelada`, como
 * `useCancelCancelledInvoiceCfdi`:
 * - `not-cancellable`: el retrieve previo la encontró ya no elegible (CFDI
 *   cancelado, timbrado pendiente, ya no cancelada…); NO se hizo el POST.
 * - `needs-confirmation`: la cancelación quedó solicitada después de abrir el
 *   diálogo, o el motivo SAT quedó fijo en otro; NO se hizo el POST.
 * - `done`: hubo POST con `200`; la respuesta dice si el CFDI quedó cancelado.
 * - `requested`: el SAT dejó la cancelación pendiente de que el receptor la
 *   acepte (`400 {"cancelacion_pendiente"}`; el backend SÍ guardó
 *   `cfdi_cancelacion_solicitada`).
 */
type CancelCancelledNotaCreditoCfdiResult =
  | { outcome: "not-cancellable"; nota: NotaCredito }
  | { outcome: "needs-confirmation"; nota: NotaCredito }
  | { outcome: "done"; nota: NotaCredito }
  | { outcome: "requested"; message: string };

/** Lo que manda el diálogo. Los tres campos son obligatorios: omitir uno no compila. */
export interface CancelCancelledNotaCreditoCfdiVariables {
  /**
   * Motivo obligatorio de toda cancelación (EC-950). En una nota ya `Cancelada`
   * el backend NO reescribe el rastro de la cancelación: lo agrega a
   * `observaciones` como nota.
   */
  motivo: string;
  /** ¿El diálogo mostraba la cancelación ya solicitada (con su aviso)? */
  shownRequested: boolean;
  /** Motivo SAT elegido, o el fijo: este caso siempre cancela un CFDI vigente. */
  motivoSat: SatCancelMotive;
}

const labelOf = (nota: { id: number; folio: string | null }) => nota.folio || `#${nota.id}`;

/**
 * Cancela ante el SAT el CFDI vigente de una nota que YA está `Cancelada` en el
 * ERP, con el mismo `POST /finanzas/notas-credito/{id}/cancelar/`
 * (nucleo-erp#1885). Para esa nota el backend solo cancela el CFDI: no cambia
 * estatus, cuenta por cobrar ni póliza, así que solo se releen las notas.
 *
 * - Candado: el MISMO `mutationKey` por nota que `useCancelNotaCredito`.
 * - Antes del POST, el retrieve FRESCO: si ya no es elegible no hay POST y se
 *   dice por qué (un CFDI que ya estaba cancelado es un aviso ℹ️: lo que se
 *   buscaba ya ocurrió); si la cancelación quedó solicitada después de abrir el
 *   diálogo o el motivo SAT quedó fijo en otro, `needs-confirmation`.
 * - Solo `cfdi_cancelado === true` en la respuesta es éxito.
 * - `cancelacion_pendiente` (por la LLAVE) y los `400` de `cfdi`, `motivo_sat` o
 *   `estatus`: el texto del backend tal cual. El `400` de `motivo` va bajo el
 *   campo del diálogo, sin toast, y el diálogo sigue abierto.
 */
export const useCancelCancelledNotaCreditoCfdi = (notaId: number) => {
  const queryClient = useQueryClient();
  const mutationKey = cancelNotaCreditoMutationKey(notaId);
  const { isRunning: isCancelling, isIdle } = useMutationLock(mutationKey);

  const mutation = useMutation<
    CancelCancelledNotaCreditoCfdiResult,
    unknown,
    CancelCancelledNotaCreditoCfdiVariables
  >({
    mutationKey,
    mutationFn: async ({ shownRequested, motivoSat, motivo }) => {
      const current = await fetchFreshNotaCredito(queryClient, notaId);
      if (!isCancelledCreditNoteCfdiCancellable(current)) {
        return { outcome: "not-cancellable", nota: current };
      }
      if (
        (!shownRequested && isCreditNoteCfdiCancellationRequested(current)) ||
        isSatCancelMotiveLockedElsewhere(getCreditNoteLockedSatCancelMotive(current), motivoSat)
      ) {
        return { outcome: "needs-confirmation", nota: current };
      }
      const posted = await postNotaCreditoCancel({ id: notaId, motivo, motivoSat });
      return posted.outcome === "requested" ? posted : { outcome: "done", nota: posted.nota };
    },
    onSuccess: async (result) => {
      if (result.outcome === "requested") {
        toastWarning(result.message);
        return;
      }
      const { outcome, nota } = result;
      if (outcome === "not-cancellable") {
        const message = cancelledCreditNoteCfdiNotCancellableMessage(nota);
        if (isCreditNoteCfdiCancelled(nota)) toast(message, { icon: "ℹ️" });
        else toast.error(message);
        return;
      }
      if (outcome === "needs-confirmation") return;
      // EC-927: el estado del CFDI se escribe antes de releer.
      await applyCreditNoteCancelResult(queryClient, nota);
      if (isCreditNoteCfdiCancelled(nota)) {
        toast.success(`CFDI de la nota ${labelOf(nota)} cancelado ante el SAT.`);
      } else {
        toastWarning(
          `No se confirmó la cancelación del CFDI de la nota ${labelOf(nota)} ante el SAT. Revisa el estado del CFDI en el detalle de la nota.`,
        );
      }
    },
    onError: (error) => {
      if (cancelNotaCreditoMotivoError(error)) return;
      toast.error(
        cancelNotaCreditoErrorMessage(error, CANCELLED_CREDIT_NOTE_CFDI_CANCEL_UNCONFIRMED_MESSAGE),
      );
    },
    // Solo el CFDI de la nota pudo cambiar: el listado y el detalle de notas.
    // Sin POST, el precheck acaba de escribir el retrieve en la caché.
    onSettled: (result) =>
      invalidateCreditNoteQueries(
        queryClient,
        "stamp",
        result?.outcome === "not-cancellable" || result?.outcome === "needs-confirmation"
          ? notaId
          : undefined,
      ),
  });

  /**
   * Dispara la cancelación salvo que ya haya una en vuelo para ESTA nota.
   * `onDone` corre al terminar con cualquier resultado salvo
   * `needs-confirmation` (que pasa la nota fresca a `onNeedsConfirmation`) y el
   * `400` de `motivo` (que pasa su mensaje a `onMotivoError`).
   */
  const cancelCfdi = (
    variables: CancelCancelledNotaCreditoCfdiVariables,
    options: {
      onDone?: () => void;
      onNeedsConfirmation?: (nota: NotaCredito) => void;
      onMotivoError?: (message: string) => void;
    } = {},
  ) => {
    if (!isIdle()) return;
    mutation.mutate(variables, {
      onSuccess: (result) =>
        result.outcome === "needs-confirmation"
          ? options.onNeedsConfirmation?.(result.nota)
          : options.onDone?.(),
      onError: (error) => {
        const motivoError = cancelNotaCreditoMotivoError(error);
        if (motivoError) options.onMotivoError?.(motivoError);
        else options.onDone?.();
      },
    });
  };

  return { cancelCfdi, isCancelling, isIdle };
};
