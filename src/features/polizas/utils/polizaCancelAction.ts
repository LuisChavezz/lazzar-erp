import type { QueryClient } from "@tanstack/react-query";
import type { CancelDialogContent } from "@/src/features/document-cancellation/components/CancelReasonDialog";
import { PrecheckError } from "@/src/hooks/useMutationLock";
import { financeCancelAction } from "@/src/features/finance-cancellation/utils/financeCancelAction";
import { refreshPoliza, writePolizaState } from "../hooks/polizaQueryCache";
import {
  isPolizaGoneError,
  PolizaChangedError,
  requireUnchangedPoliza,
} from "../hooks/requireUnchangedPoliza";
import { cancelarPoliza, type CancelarPolizaResponse } from "../services/actions";
import type { Poliza } from "../interfaces/poliza.interface";
import { cancelarPolizaDescription } from "./cancelarPolizaCopy";

/**
 * Prefijo de la llave de la cancelación: `usePendingPolizaIds` lee de él las
 * pólizas en vuelo (el id va en el segundo segmento, `selectMutationRecordId`).
 */
export const cancelarPolizaMutationKey = ["cancelar-poliza"] as const;

/** Lo mínimo para cancelar y describir la póliza. */
export type PolizaCancelTarget = Pick<Poliza, "id" | "folio" | "estatus">;

/**
 * "Cancelar póliza" con motivo (`POST /finanzas/polizas/{id}/cancelar/`,
 * nucleo-erp#1356, EC-950; exige `CANCELAR-FIN-POLIZAS`). ES LA ÚNICA VÍA: nunca
 * un `PATCH { estatus }`, el camino que contabilizaría una póliza descuadrada.
 * Un `Borrador` solo cambia de estatus; una `Contabilizada` genera además una
 * contrapóliza (`contrapoliza_id`), que aparece con el refetch. El texto sale
 * del estatus con que se ABRIÓ el diálogo, y justo antes del `POST` se relee la
 * póliza: si ya tiene otro, no se cancela (`requireUnchangedPoliza`).
 */
export const polizaCancelDialogContent = (
  queryClient: QueryClient,
  poliza: PolizaCancelTarget,
  etiqueta: string,
): CancelDialogContent<CancelarPolizaResponse> => {
  const action = financeCancelAction<CancelarPolizaResponse>({
    mutationKey: [...cancelarPolizaMutationKey, poliza.id],
    run: async (motivo) => {
      await requireUnchangedPoliza(queryClient, poliza, "cancel");
      return cancelarPoliza(poliza.id, motivo);
    },
    // Solo estatus y datos de la cancelación (EC-927), en cada lista y en el
    // detalle; la contrapóliza llega con la relectura.
    applyResult: (client, result) => writePolizaState(client, poliza.id, result),
    refresh: (client) => void refreshPoliza(client, poliza.id),
    documentLabel: "la póliza",
    successMessage: (result) =>
      typeof result?.contrapoliza_id === "number"
        ? "Póliza cancelada. Se generó una contrapóliza que revierte el asiento."
        : "Póliza cancelada correctamente",
  });
  return {
    action: {
      ...action,
      // La lectura previa falló sin decir nada de la póliza (red, 5xx, 403), o
      // dice que cambió de estatus: la cancelación no salió y el diálogo sigue
      // abierto con su motivo. Con el estatus nuevo ya en el detalle, el listado
      // pinta además el aviso dentro del diálogo y deshabilita el envío.
      classifyError: (error) =>
        error instanceof PolizaChangedError ||
        (error instanceof PrecheckError && error.cause !== undefined && !isPolizaGoneError(error))
          ? { kind: "other", message: error.message }
          : action.classifyError(error),
    },
    title: "Cancelar póliza",
    description: cancelarPolizaDescription(etiqueta, poliza.estatus),
    submitLabel: "Cancelar póliza",
    pendingLabel: "Cancelando…",
    motivoPlaceholder: "Explica por qué se cancela la póliza",
  };
};
