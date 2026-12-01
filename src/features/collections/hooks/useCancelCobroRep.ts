import { useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { cancelacionPendienteMessage } from "@/src/utils/cancelacionPendienteMessage";
import { toastWarning } from "@/src/utils/toastWarning";
import { cancelCobroRep, getCobro } from "../services/actions";
import type { Cobro } from "../interfaces/collection.interface";
import {
  cancelCobroRepErrorMessage,
  getCobroRepCancelPrecheck,
  getCobroRepNotCancellableMessage,
} from "../utils/cobroRepCancellation";
import { cobroLabel } from "../utils/collection.utils";
import type { SatCancelMotive } from "@/src/constants/satCancelMotives";
import { COBRO_REP_FIELDS, refreshCobro } from "./cobroQueryCache";
import { useCobroAction } from "./useCobroAction";

/** Candado de la cancelación del REP, ÚNICO por cobro (ver `useCancelCobroRep`). */
export const cancelCobroRepMutationKey = (cobroId: number) => ["cancel-cobro-rep", cobroId] as const;

/**
 * Resultado de cancelar el REP:
 * - `cancelled`: el SAT lo canceló; `cobro` ya viene sin `rep_*`.
 * - `not-cancellable`: el retrieve previo ya no traía un REP que cancelar y NO
 *   se hizo el POST.
 * - `needs-confirmation`: el motivo SAT quedó fijo en otro distinto del elegido
 *   después de abrir el diálogo; NO se hizo el POST y `cobro` (el fresco) va al
 *   diálogo, que muestra el motivo fijo y pide confirmar de nuevo.
 * - `requested`: el SAT dejó la cancelación pendiente de que el receptor la
 *   acepte (`cancelacion_pendiente`). No es un éxito, pero tampoco un fallo: el
 *   REP sigue vigente, el backend guardó `rep_cancelacion_solicitada` y el
 *   motivo (que queda fijo para el reintento) y `message` es su texto tal cual.
 *   El `400` no trae el cobro: `cobro` es un retrieve posterior, o falta si ese
 *   retrieve falló (entonces no se escribe el precheck, ya viejo, y queda la
 *   relectura).
 */
export type CancelCobroRepResult =
  | { outcome: "cancelled"; cobro: Cobro }
  | { outcome: "not-cancellable"; cobro: Cobro }
  | { outcome: "needs-confirmation"; cobro: Cobro }
  | { outcome: "requested"; cobro?: Cobro; message: string };

/**
 * Cancela el REP de UN cobro ante el SAT (`POST /finanzas/cobros/{id}/cancelar-rep/`),
 * sobre el esqueleto compartido `useCobroAction` (candado por cobro, cobro
 * fresco, escritura de los campos del REP en las listas y el detalle):
 *
 * - Antes del POST pide el retrieve FRESCO (`getCobroRepCancelPrecheck`): si
 *   ya no tiene un REP cancelable, NO hace el POST; si el motivo SAT quedó fijo
 *   en otro distinto del elegido, tampoco: `needs-confirmation`, como en
 *   facturas.
 * - Manda el motivo SAT del diálogo (`motivo_sat`, EC-808) y el `motivo` que
 *   exige toda cancelación (EC-950): los dos obligatorios en el disparador
 *   (`cancelRep({ variables: { motivoSat, motivo }, ... })`).
 * - Al TERMINAR, con cualquier resultado, relee las listas de cobros y el
 *   detalle (`refreshCobro`): son las únicas cachés que pintan el REP (la sección
 *   "Cobros" del detalle de CxC lee el listado sin filtros). Cancelar el REP no
 *   mueve saldos, banco ni póliza, así que no se relee nada más.
 */
export const useCancelCobroRep = (cobroId: number) => {
  const queryClient = useQueryClient();

  const { trigger: cancelRep, isRunning: isCancellingRep, isIdle } = useCobroAction<
    CancelCobroRepResult,
    { motivoSat: SatCancelMotive; motivo: string }
  >({
    mutationKey: cancelCobroRepMutationKey(cobroId),
    cobroId,
    run: async (current, { motivoSat, motivo }) => {
      const stop = getCobroRepCancelPrecheck(current, motivoSat);
      if (stop) return { outcome: stop, cobro: current };
      try {
        return { outcome: "cancelled", cobro: await cancelCobroRep({ id: cobroId, motivoSat, motivo }) };
      } catch (error) {
        const message = cancelacionPendienteMessage(error);
        if (!message) throw error;
        // El backend guardó la solicitud y el motivo: se relee el cobro para no
        // escribir el precheck, anterior a ese cambio.
        const saved = await getCobro(cobroId).catch(() => undefined);
        return { outcome: "requested", cobro: saved, message };
      }
    },
    resultFields: COBRO_REP_FIELDS,
    onSuccess: (result) => {
      if (result.outcome === "requested") {
        toastWarning(result.message);
        return;
      }
      if (result.outcome === "not-cancellable") {
        toast.error(getCobroRepNotCancellableMessage(result.cobro));
        return;
      }
      // El diálogo muestra el motivo fijo y pide confirmar de nuevo; no hay toast.
      if (result.outcome === "needs-confirmation") return;
      toast.success(`REP del cobro ${cobroLabel(result.cobro)} cancelado ante el SAT`);
    },
    errorMessage: cancelCobroRepErrorMessage,
    onSettled: () => {
      void refreshCobro(queryClient, cobroId);
    },
  });

  return { cancelRep, isCancellingRep, isIdle };
};
