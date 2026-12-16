import { useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { stampCobroRep } from "../services/actions";
import type { Cobro } from "../interfaces/collection.interface";
import { cobroLabel } from "../utils/collection.utils";
import { COBRO_REP_FIELDS, refreshCobro } from "./cobroQueryCache";
import { useCobroAction } from "./useCobroAction";
import {
  getCobroRepPendingMessage,
  isCobroRepPending,
  isCobroRepStampable,
  stampCobroRepErrorMessage,
} from "../utils/cobroRepStamping";

/** Candado del timbrado del REP, ÚNICO por cobro (ver `useStampCobroRep`). */
export const stampCobroRepMutationKey = (cobroId: number) => ["stamp-cobro-rep", cobroId] as const;

/**
 * Resultado de timbrar. `not-stampable`: el retrieve previo encontró el cobro
 * ya con REP, con un timbrado pendiente de confirmación, ya no `Aplicado` y
 * activo, o con alguna factura que no es PPD, y NO se hizo el POST.
 */
export type StampCobroRepResult =
  | { outcome: "stamped"; cobro: Cobro }
  | { outcome: "not-stampable"; cobro: Cobro };

/**
 * Timbra el REP de UN cobro (`POST /finanzas/cobros/{id}/timbrar-rep/`), un
 * acto fiscal irreversible. Mismo esquema que `useStampInvoice` (Facturación),
 * sobre el esqueleto compartido `useCobroAction`:
 *
 * - Candado contra el doble envío: la mutación misma, con `mutationKey` POR
 *   COBRO (`useMutationLock`).
 * - Antes del POST pide el retrieve FRESCO del cobro: si ya trae `rep_uuid`,
 *   `rep_pendiente`, dejó de ser un `Aplicado` activo o no es de facturas PPD
 *   (`isCobroRepStampable`), NO hace el POST.
 * - De la respuesta 200 solo se escriben los campos del REP, en las listas y en
 *   el detalle.
 * - Al TERMINAR, con cualquier resultado, relee las listas y el detalle: un 400
 *   por falla de Facturama también deja `rep_pendiente` guardado. El REP no
 *   toca saldos, banco ni póliza, así que no se relee nada más.
 */
export const useStampCobroRep = (cobroId: number) => {
  const queryClient = useQueryClient();

  const { trigger: stamp, isRunning: isStamping, isIdle } = useCobroAction<StampCobroRepResult>({
    mutationKey: stampCobroRepMutationKey(cobroId),
    cobroId,
    run: async (current) => {
      if (!isCobroRepStampable(current)) return { outcome: "not-stampable", cobro: current };
      return { outcome: "stamped", cobro: await stampCobroRep(cobroId) };
    },
    resultFields: COBRO_REP_FIELDS,
    onSuccess: ({ outcome, cobro }) => {
      const label = cobroLabel(cobro);
      if (outcome === "not-stampable") {
        toast.error(
          cobro.rep_uuid
            ? `El cobro ${label} ya tenía REP (UUID ${cobro.rep_uuid}).`
            : isCobroRepPending(cobro)
              ? getCobroRepPendingMessage(cobro)
              : cobro.facturas_ppd !== true
                ? `El REP del cobro ${label} no aplica: no todas sus facturas son PPD.`
                : `El REP del cobro ${label} ya no puede timbrarse.`,
        );
        return;
      }
      toast.success(
        cobro.rep_uuid ? `REP del cobro ${label} timbrado. UUID ${cobro.rep_uuid}` : `REP del cobro ${label} timbrado`,
      );
    },
    errorMessage: stampCobroRepErrorMessage,
    onSettled: () => {
      void refreshCobro(queryClient, cobroId);
    },
  });

  return { stamp, isStamping, isIdle };
};
