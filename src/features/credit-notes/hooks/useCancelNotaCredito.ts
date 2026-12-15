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
  creditNoteNotCancellableMessage,
  getCreditNoteLockedSatCancelMotive,
  isCreditNoteCancellable,
  isCreditNoteCfdiCancellationRequested,
  isCreditNoteCfdiCancelled,
} from "../utils/creditNoteCancellation";
import { getCreditNoteCancelBlockReason, isCreditNoteStamped } from "../utils/creditNoteStamping";
import { cancelNotaCreditoErrorMessage, isUnconfirmedFailure } from "../utils/creditNoteErrors";
import {
  applyCreditNoteCancelResult,
  cancelNotaCreditoMotivoError,
  cancelNotaCreditoMutationKey,
  postNotaCreditoCancel,
} from "../utils/creditNoteCancelAction";
import { fetchFreshNotaCredito } from "./fetchFreshNotaCredito";
import { invalidateCreditNoteQueries } from "./invalidateCreditNoteQueries";

/**
 * Resultado de cancelar, como `CancelInvoiceResult`:
 * - `not-cancellable`: el retrieve previo encontró la nota ya `Cancelada` o con
 *   el timbrado pendiente de confirmación; NO se hizo el POST.
 * - `needs-confirmation`: después de abrir el diálogo la nota se timbró, su
 *   cancelación quedó solicitada o su motivo SAT quedó fijo en otro distinto del
 *   elegido, y el diálogo no lo avisaba; NO se hizo el POST y el diálogo pide
 *   confirmar de nuevo con la nota fresca.
 * - `requested`: el SAT dejó la cancelación pendiente de que el receptor la
 *   acepte (`400 {"cancelacion_pendiente"}`). No es un éxito ni un fallo: la nota
 *   sigue `Emitida` y el backend guardó `cfdi_cancelacion_solicitada`.
 */
export type CancelNotaCreditoResult =
  | { outcome: "cancelled"; nota: NotaCredito }
  | { outcome: "not-cancellable"; nota: NotaCredito }
  | { outcome: "needs-confirmation"; nota: NotaCredito }
  | { outcome: "requested"; message: string };

/** Lo que manda el diálogo. Los cuatro campos son obligatorios: omitir uno no compila. */
export interface CancelNotaCreditoVariables {
  /** Motivo de la cancelación, obligatorio (nucleo-erp#1356, EC-950). */
  motivo: string;
  /**
   * Motivo SAT elegido (o el fijo) cuando el diálogo mostraba un CFDI vigente
   * (`willCreditNoteCancelReachSat`); `null` cuando no iba al SAT.
   */
  motivoSat: SatCancelMotive | null;
  /** ¿El diálogo mostraba la nota con un CFDI vigente (con el aviso del SAT)? */
  shownStamped: boolean;
  /** ¿El diálogo mostraba la cancelación ya solicitada (con su aviso)? */
  shownRequested: boolean;
}

/**
 * ¿Hay que detener la cancelación para volver a confirmar? Si el retrieve
 * fresco trae un CFDI vigente que el diálogo no mostraba (`cancelar/` lo
 * cancelaría ante el SAT sin aviso), si trae la cancelación solicitada y el
 * diálogo no la mostraba, o si el motivo SAT quedó fijo en otro distinto del
 * elegido (el backend respondería 400). Igual que `useCancelInvoice`.
 */
export const creditNoteCancelNeedsConfirmation = (
  current: NotaCredito,
  { motivoSat, shownStamped, shownRequested }: Omit<CancelNotaCreditoVariables, "motivo">,
): boolean =>
  (!shownStamped && isCreditNoteStamped(current) && !isCreditNoteCfdiCancelled(current)) ||
  (!shownRequested && isCreditNoteCfdiCancellationRequested(current)) ||
  isSatCancelMotiveLockedElsewhere(getCreditNoteLockedSatCancelMotive(current), motivoSat);

const labelOf = (nota: { id: number; folio: string | null }) => nota.folio || `#${nota.id}`;

/**
 * Cancela UNA nota de crédito (`POST /finanzas/notas-credito/{id}/cancelar/`),
 * con el esquema de `useCancelInvoice` (nucleo-erp#1885, EC-1105).
 *
 * - Candado contra el doble envío: la mutación misma, con `mutationKey` por nota
 *   (`cancelNotaCreditoMutationKey`). Dos cancelaciones de una nota EMITIDA
 *   devolverían su importe dos veces a la cuenta por cobrar.
 * - Antes del POST, el retrieve FRESCO (`fetchFreshNotaCredito`): una nota ya
 *   cancelada o con el timbrado pendiente no se manda (`not-cancellable`), y lo
 *   que cambió desde que se abrió el diálogo pide confirmar de nuevo
 *   (`creditNoteCancelNeedsConfirmation`).
 * - Una timbrada SÍ se cancela: `cancelar/` cancela antes su CFDI ante el SAT con
 *   `motivo_sat`. `cancelacion_pendiente` es el resultado `requested`: aviso ⚠️ con
 *   el texto del backend y el diálogo se cierra.
 * - Errores: el `400` de `motivo` bajo el campo, sin toast; el resto, con el texto
 *   del backend tal cual (`cancelNotaCreditoErrorMessage`: `cfdi`, `motivo_sat`,
 *   `estatus`…) en un toast y en el diálogo, que queda abierto para reintentar.
 * - Al terminar: tras una cancelación real (o un corte sin respuesta, que pudo
 *   aplicarla) escribe el estatus en las filas (EC-927) y relee la nota, la
 *   factura, la cuenta por cobrar, el pedido y las pólizas (contrapóliza). Con
 *   cualquier otro resultado relee la nota: un `400 {"cfdi"}` de Facturama sin
 *   respuesta deja la reserva y el motivo fijo, y `requested` deja la solicitud.
 */
export const useCancelNotaCredito = (notaId: number) => {
  const queryClient = useQueryClient();
  const mutationKey = cancelNotaCreditoMutationKey(notaId);
  const { isRunning: isCancelling, isIdle } = useMutationLock(mutationKey);

  const mutation = useMutation<CancelNotaCreditoResult, unknown, CancelNotaCreditoVariables>({
    mutationKey,
    mutationFn: async ({ motivo, ...shown }) => {
      const current = await fetchFreshNotaCredito(queryClient, notaId);
      if (!isCreditNoteCancellable(current) || getCreditNoteCancelBlockReason(current) !== null) {
        return { outcome: "not-cancellable", nota: current };
      }
      if (creditNoteCancelNeedsConfirmation(current, shown)) {
        return { outcome: "needs-confirmation", nota: current };
      }
      const posted = await postNotaCreditoCancel({ id: notaId, motivo, motivoSat: shown.motivoSat });
      return posted.outcome === "requested" ? posted : { outcome: "cancelled", nota: posted.nota };
    },
    onSuccess: async (result) => {
      if (result.outcome === "requested") {
        toastWarning(result.message);
        return;
      }
      if (result.outcome === "not-cancellable") {
        toast.error(creditNoteNotCancellableMessage(result.nota));
        return;
      }
      // El diálogo muestra el aviso y pide confirmar de nuevo; no hay toast.
      if (result.outcome === "needs-confirmation") return;
      await applyCreditNoteCancelResult(queryClient, result.nota);
      toast.success(
        isCreditNoteCfdiCancelled(result.nota)
          ? `Nota de crédito ${labelOf(result.nota)} cancelada; su CFDI quedó cancelado ante el SAT.`
          : "Nota de crédito cancelada correctamente",
      );
    },
    onError: (error) => {
      // El `400` de `motivo` lo pinta el diálogo bajo el campo; no cambió nada.
      if (cancelNotaCreditoMotivoError(error)) return;
      toast.error(cancelNotaCreditoErrorMessage(error));
    },
    // Espera a la nota (`invalidateCreditNoteQueries`): el diálogo sigue
    // "pendiente" hasta que el listado refleja el resultado.
    onSettled: (result, error) => {
      // Sin POST, el precheck acaba de escribir el retrieve en la caché.
      if (result?.outcome === "not-cancellable" || result?.outcome === "needs-confirmation") {
        return invalidateCreditNoteQueries(queryClient, "stamp", notaId);
      }
      const applied = result?.outcome === "cancelled" || isUnconfirmedFailure(error);
      if (applied) void queryClient.invalidateQueries({ queryKey: ["polizas"] });
      return invalidateCreditNoteQueries(queryClient, applied ? "balances" : "stamp");
    },
  });

  /**
   * Dispara la cancelación salvo que ya haya una en vuelo para ESTA nota
   * (consulta síncrona a la caché). `onSuccess` corre al terminar sin error y sin
   * pedir reconfirmación (incluidas `requested` y `not-cancellable`, que también
   * cierran el diálogo); `onNeedsConfirmation` recibe la nota fresca; `onError`,
   * el mismo mensaje que el toast; `onMotivoError`, el `400` de `motivo`.
   */
  const cancel = (
    variables: CancelNotaCreditoVariables,
    options: {
      onSuccess?: () => void;
      onNeedsConfirmation?: (nota: NotaCredito) => void;
      onError?: (message: string) => void;
      onMotivoError?: (message: string) => void;
    } = {},
  ) => {
    if (!isIdle()) return;
    mutation.mutate(variables, {
      onSuccess: (result) =>
        result.outcome === "needs-confirmation"
          ? options.onNeedsConfirmation?.(result.nota)
          : options.onSuccess?.(),
      onError: (error) => {
        const motivoError = cancelNotaCreditoMotivoError(error);
        if (motivoError) options.onMotivoError?.(motivoError);
        else options.onError?.(cancelNotaCreditoErrorMessage(error));
      },
    });
  };

  return { cancel, isCancelling, isIdle };
};
