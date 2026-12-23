import { useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { PrecheckError } from "@/src/hooks/useMutationLock";
import { buildCobroPayloadFromCobro, updateCobro } from "../services/actions";
import { cobroLabel } from "../utils/collection.utils";
import { isActionOutcomeUnknown } from "@/src/utils/actionOutcome";
import type { Cobro } from "../interfaces/collection.interface";
import {
  COBRO_DRAFT_APPLY_WITHOUT_LINES_MESSAGE,
  COBRO_DRAFT_NOT_DRAFT_MESSAGE,
  sameCobroApplyTerms,
  type CobroApplyTerms,
} from "../utils/cobroDraft";
import { COBRO_APPLY_FIELDS, refreshCobro, refreshCobroEffects } from "./cobroQueryCache";
import { parseCobroError } from "./useSaveCobro";
import { useCobroAction } from "./useCobroAction";

/** Candado de "Aplicar", ÚNICO por cobro. */
export const applyCobroDraftMutationKey = (cobroId: number) => ["apply-cobro-draft", cobroId] as const;

export const COBRO_APPLY_UNCONFIRMED_MESSAGE =
  "No se recibió respuesta del servidor: el cobro pudo haberse aplicado. Actualiza los datos antes de volver a intentarlo.";

/**
 * Mensaje de un fallo al aplicar: los errores de negocio de `aplicar_cobro`
 * ("Importe 60 excede saldo 50 de la CxC 15.", factura cancelada, moneda) llegan
 * aquí, porque un borrador no se valida al guardarse. Un cliente o una cuenta
 * que se desactivó (el botón no lo sabe si el catálogo no cargó o cambió con la
 * confirmación abierta) sale con su aviso de inactivo (`parseCobroError`).
 */
const applyCobroErrorMessage = (error: unknown): string => {
  if (isActionOutcomeUnknown(error)) return COBRO_APPLY_UNCONFIRMED_MESSAGE;
  const parsed = parseCobroError(error, [], { isUpdate: true });
  return parsed.messages.length > 0 ? parsed.messages.join("\n") : parsed.formError ?? "No se pudo aplicar el cobro.";
};

/**
 * Resultado de aplicar. `needs-confirmation`: el borrador ya no es el que se
 * confirmó (total, cuenta o líneas) y NO se hizo el PATCH; `cobro` (el fresco) va
 * al diálogo, que lo muestra y pide confirmar de nuevo, como "Cancelar REP".
 */
export type ApplyCobroDraftResult =
  | { outcome: "applied"; cobro: Cobro }
  | { outcome: "needs-confirmation"; cobro: Cobro };

/**
 * Aplica UN borrador desde su detalle (`PATCH /finanzas/cobros/{id}/` con el
 * cobro completo y `estatus: "Aplicado"`), sobre el esqueleto `useCobroAction`
 * (candado por cobro, retrieve FRESCO antes de la petición):
 *
 * - Con el cobro fresco, si ya no es `Borrador` o no tiene líneas, NO hace el
 *   PATCH y avisa el motivo.
 * - Tampoco si cambió lo que se confirmó (`confirmed`, lo que mostraba el
 *   diálogo; ver `sameCobroApplyTerms`): `needs-confirmation`.
 * - El payload sale del cobro fresco (`buildCobroPayloadFromCobro`), no de la
 *   fila: aplica exactamente lo que está guardado.
 * - Al terminar bien escribe `estatus` y `folio` y relee todo lo que mueve un
 *   cobro aplicado. Ante un error se releen el cobro (listas y detalle) y las CxC
 *   (saldos que cambiaron por debajo); sin respuesta, todo el conjunto.
 *
 * No espera a otras escrituras del cobro: el diálogo no debe llamar a `apply`
 * mientras haya una (`isCobroWritePending`, EC-1167). `isApplying` es solo la
 * aplicación que disparó ESTA instancia.
 */
export const useApplyCobroDraft = (cobroId: number) => {
  const queryClient = useQueryClient();

  const { trigger: apply, isOwnRunning: isApplying } = useCobroAction<
    ApplyCobroDraftResult,
    { confirmed: CobroApplyTerms }
  >({
    mutationKey: applyCobroDraftMutationKey(cobroId),
    cobroId,
    run: async (current, { confirmed }) => {
      if (current.estatus !== "Borrador") throw new PrecheckError(COBRO_DRAFT_NOT_DRAFT_MESSAGE);
      if (current.cobro_detalles.length === 0) throw new PrecheckError(COBRO_DRAFT_APPLY_WITHOUT_LINES_MESSAGE);
      if (!sameCobroApplyTerms(confirmed, current)) {
        return { outcome: "needs-confirmation", cobro: current };
      }
      return {
        outcome: "applied",
        cobro: await updateCobro(cobroId, buildCobroPayloadFromCobro(current, "Aplicado")),
      };
    },
    resultFields: COBRO_APPLY_FIELDS,
    onSuccess: ({ outcome, cobro }) => {
      if (outcome === "needs-confirmation") {
        // El diálogo muestra los datos nuevos; el detalle y las listas se releen.
        void refreshCobro(queryClient, cobroId);
        return;
      }
      void refreshCobroEffects(queryClient, cobroId);
      toast.success(`Cobro ${cobroLabel(cobro)} aplicado`);
    },
    errorMessage: applyCobroErrorMessage,
    onError: (outcomeUnknown) => {
      if (outcomeUnknown) {
        void refreshCobroEffects(queryClient, cobroId);
        return;
      }
      void refreshCobro(queryClient, cobroId);
      void queryClient.invalidateQueries({ queryKey: ["accounts-receivable"] });
    },
  });

  return { apply, isApplying };
};
