import { useSyncExternalStore } from "react";
import { notifyManager, useQueryClient } from "@tanstack/react-query";
import { useDialogSession } from "@/src/hooks/useDialogSession";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import type { NotaCreditoListRow } from "../interfaces/credit-note.interface";
import { notaCreditoDetailOptions } from "./useNotaCreditoDetail";

/** La fila con la que se abre el diálogo y cuándo se cargó su lista. */
interface CreditNoteDialogSeed {
  row: NotaCreditoListRow | undefined;
  /** `dataUpdatedAt` de esa lista; `0` = no se sabe (aún no ha cargado). */
  updatedAt: number;
}

/**
 * La nota de los diálogos del listado (detalle, emisión y cancelación). Su
 * estado sale de UNA fuente, `["credit-note-detail", id]`, y no de las listas:
 * con filtros de servidor, una lista puede no traer la nota, ser vieja o seguir
 * mostrando las filas del filtro anterior. Se relee en cada apertura, y las
 * mutaciones ya invalidan esa llave.
 *
 * - **Abre al instante** con la fila, copiada al abrir (`useDialogSession`).
 *   La fila también aporta lo que el detalle no trae: `vendedor` y
 *   `vendedor_nombre`.
 * - La entrada en caché puede ser ANTERIOR a la fila (`fetchFreshNotaCredito` la
 *   deja ahí unos minutos): solo se usa si se actualizó en ESTA apertura o si es
 *   igual de reciente que la fila. Sin la fecha de la fila, solo lo primero.
 * - `isGone`: el error ACTUAL es un `404` y llegó en ESTA apertura, lo único que
 *   dice que la nota ya no existe. Con `isFetchedAfterMount`, un `404` anterior
 *   no cuenta: si algo cambió desde que se abrió y el error actual es un `404`,
 *   es de ahora (una lectura exitosa lo habría quitado). No se usa el
 *   `isDefinitiveError` de `useGuardedQuery`: sigue en `true` si después falla
 *   por otra causa (un 500). La opción solo evita reintentar y avisar el `404`.
 *
 * `id` en `null`: ningún diálogo abierto y la consulta apagada.
 */
export const useCreditNoteDialogNota = (id: number | null, seed: CreditNoteDialogSeed) => {
  const queryClient = useQueryClient();
  const options = notaCreditoDetailOptions(id);
  const { data, isFetchedAfterMount } = useGuardedQuery(options, {
    toastId: "credit-note-dialog-refetch-error",
    isDefinitiveError: isNotFoundError,
  });
  // Estado crudo de la consulta (su objeto cambia con cada actualización). Con
  // suscripción: una lectura suelta en el render quedaría memoizada.
  const state = useSyncExternalStore(
    (onChange) => queryClient.getQueryCache().subscribe(notifyManager.batchCalls(onChange)),
    () => queryClient.getQueryState(options.queryKey),
    () => undefined,
  );
  const dataUpdateCount = state?.dataUpdateCount ?? 0;
  const { snapshot } = useDialogSession(id !== null, { ...seed, dataUpdateCount });

  if (id === null) return { nota: undefined, isGone: false };
  const row = snapshot.row?.id === id ? snapshot.row : undefined;
  const isCurrent =
    !row ||
    dataUpdateCount > snapshot.dataUpdateCount ||
    (snapshot.updatedAt > 0 && (state?.dataUpdatedAt ?? 0) >= snapshot.updatedAt);
  return {
    nota: data && isCurrent ? { ...row, ...data } : row,
    isGone: isNotFoundError(state?.error) && isFetchedAfterMount,
  };
};
