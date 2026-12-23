import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { PrecheckError } from "@/src/hooks/useMutationLock";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { firstDrfFieldMessage } from "@/src/utils/firstDrfFieldMessage";
import { deleteCobro } from "../services/actions";
import { cobroLabel } from "../utils/collection.utils";
import { isActionOutcomeUnknown } from "@/src/utils/actionOutcome";
import { COBRO_DRAFT_NOT_DRAFT_MESSAGE } from "../utils/cobroDraft";
import { cobroDetailKey } from "./cobroDetailOptions";
import { refreshCobro, refreshCobroLists, removeCobroFromLists } from "./cobroQueryCache";
import { useCobroAction } from "./useCobroAction";

/** Candado de "Eliminar", ÚNICO por cobro. */
export const deleteCobroDraftMutationKey = (cobroId: number) => ["delete-cobro-draft", cobroId] as const;

export const COBRO_DELETE_UNCONFIRMED_MESSAGE =
  "No se recibió respuesta del servidor: el borrador pudo haberse eliminado. Actualiza los datos antes de volver a intentarlo.";

/** Mensaje de un fallo del DELETE (403 `detail`, 404, 500) con el texto del backend. */
const deleteCobroDraftErrorMessage = (error: unknown): string =>
  (isActionOutcomeUnknown(error) ? COBRO_DELETE_UNCONFIRMED_MESSAGE : undefined) ??
  firstDrfFieldMessage(error) ??
  extractErrorMessage(error, "No se pudo eliminar el borrador.");

/**
 * Elimina UN borrador sin folio (`DELETE /finanzas/cobros/{id}/`), sobre el
 * esqueleto `useCobroAction` (candado por cobro, retrieve FRESCO antes):
 *
 * - Con el cobro fresco, si ya no es `Borrador` o ya tiene folio, NO hace el
 *   DELETE: con folio se cancela, para no dejar un hueco en la serie. El
 *   backend ya no asigna folio a un borrador (lo hace al aplicar); la guarda
 *   queda por defensa, para borradores anteriores a ese cambio.
 * - Al terminar bien llama PRIMERO a `onDeleted`, que cierra sus diálogos: si el
 *   detalle siguiera abierto, su siguiente lectura daría `404` y diría que el
 *   cobro "ya no existe". Después lo quita de todas las listas y las relee, sin
 *   releer el detalle; solo cancela una lectura suya en vuelo, que salió antes y
 *   lo daría por existente en una apertura posterior (EC-1167). Un borrador no
 *   movió saldos, banco ni póliza: no hay nada más que refrescar.
 * - Si se salió de la ruta a medio eliminar, `onDeleted` ya no cierra nada: un
 *   detalle abierto es de otra visita y sí se relee, para que su `404` lo cierre.
 */
export const useDeleteCobroDraft = (cobroId: number, onDeleted: (cobroId: number) => void) => {
  const queryClient = useQueryClient();
  const isMountedRef = useRef(false);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const { trigger: remove, isRunning: isDeleting, isIdle } = useCobroAction({
    mutationKey: deleteCobroDraftMutationKey(cobroId),
    cobroId,
    run: async (current) => {
      if (current.estatus !== "Borrador") throw new PrecheckError(COBRO_DRAFT_NOT_DRAFT_MESSAGE);
      if (current.folio) {
        throw new PrecheckError(
          `El borrador ya tiene el folio ${current.folio}: cancélalo en lugar de eliminarlo para no dejar un hueco en la serie.`,
        );
      }
      await deleteCobro(cobroId);
      return { cobro: current };
    },
    resultFields: [],
    onSuccess: async ({ cobro }) => {
      onDeleted(cobroId);
      const detail = { queryKey: cobroDetailKey(cobroId), exact: true };
      await queryClient.cancelQueries(detail);
      if (!isMountedRef.current) void queryClient.invalidateQueries(detail);
      await removeCobroFromLists(queryClient, cobroId);
      void refreshCobroLists(queryClient);
      toast.success(`Borrador ${cobroLabel(cobro)} eliminado`);
    },
    errorMessage: deleteCobroDraftErrorMessage,
    onError: () => {
      void refreshCobro(queryClient, cobroId);
    },
  });

  return { remove, isDeleting, isIdle };
};
