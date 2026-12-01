import { useSyncExternalStore } from "react";
import {
  notifyManager,
  useQueryClient,
  type DefaultError,
  type QueryKey,
  type UseQueryOptions,
} from "@tanstack/react-query";
import { useDialogSession } from "@/src/hooks/useDialogSession";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";

interface DialogRecordOptions<TRecord, TRow extends TRecord, TQueryKey extends QueryKey> {
  /**
   * La consulta del detalle de `id`, con `refetchOnMount: "always"` (se relee en
   * cada apertura) y apagada si `id` es `null`.
   */
  options: UseQueryOptions<TRecord, DefaultError, TRecord, TQueryKey> & { queryKey: TQueryKey };
  /** La fila con la que se abre el diálogo, si su lista la trae. */
  row: TRow | undefined;
  /** `dataUpdatedAt` de esa lista; `0` = no se sabe (aún no ha cargado). */
  rowUpdatedAt: number;
  /** Único por listado — ver `useGuardedQuery`. */
  toastId: string;
}

/**
 * El registro de los diálogos de un listado con filtros de servidor. Su estado
 * sale de UNA fuente, la consulta de su detalle, y no de las listas: una lista
 * puede no traer el registro, ser vieja o seguir mostrando las filas del filtro
 * anterior. Se relee en cada apertura, y las mutaciones invalidan esa llave.
 *
 * - **Abre al instante** con la fila, copiada al abrir (`useDialogSession`).
 *   La fila también aporta lo que el detalle no trae.
 * - La entrada en caché puede ser ANTERIOR a la fila (otra lectura la dejó ahí):
 *   solo se usa si se actualizó en ESTA apertura o si es igual de reciente que la
 *   fila. Sin la fecha de la fila, solo lo primero.
 * - `isGone`: el error ACTUAL es un `404` y llegó en ESTA apertura, lo único que
 *   dice que el registro ya no existe. Con `isFetchedAfterMount`, un `404`
 *   anterior no cuenta: si algo cambió desde que se abrió y el error actual es un
 *   `404`, es de ahora (una lectura exitosa lo habría quitado). No se usa el
 *   `isDefinitiveError` de `useGuardedQuery`: sigue en `true` si después falla
 *   por otra causa (un 500). La opción solo evita reintentar y avisar el `404`.
 *
 * `id` en `null`: ningún diálogo abierto y la consulta apagada.
 */
export const useDialogRecord = <
  TRecord extends { id: number },
  TRow extends TRecord,
  TQueryKey extends QueryKey,
>(
  id: number | null,
  { options, row, rowUpdatedAt, toastId }: DialogRecordOptions<TRecord, TRow, TQueryKey>,
): { record: TRecord | (TRow & TRecord) | undefined; isGone: boolean } => {
  const queryClient = useQueryClient();
  const { data, isFetchedAfterMount } = useGuardedQuery(options, {
    toastId,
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
  const { snapshot } = useDialogSession(id !== null, {
    row,
    updatedAt: rowUpdatedAt,
    dataUpdateCount,
  });

  if (id === null) return { record: undefined, isGone: false };
  const openingRow = snapshot.row?.id === id ? snapshot.row : undefined;
  const isCurrent =
    !openingRow ||
    dataUpdateCount > snapshot.dataUpdateCount ||
    (snapshot.updatedAt > 0 && (state?.dataUpdatedAt ?? 0) >= snapshot.updatedAt);
  return {
    record: data && isCurrent ? { ...openingRow, ...data } : openingRow,
    isGone: isNotFoundError(state?.error) && isFetchedAfterMount,
  };
};
