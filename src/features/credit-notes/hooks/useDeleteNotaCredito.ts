import {
  mutationOptions,
  useMutation,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import toast from "react-hot-toast";
import { deleteNotaCredito } from "../services/actions";
import { parseNotaCreditoError } from "./useCreateNotaCredito";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import type { NotaCreditoListRow } from "../interfaces/credit-note.interface";
import { invalidateCreditNoteQueries } from "./invalidateCreditNoteQueries";
import { logUnexpectedError } from "../utils/creditNoteErrors";

/**
 * Llave del borrado: el listado lee de la `MutationCache` qué notas tienen un
 * borrado en vuelo (`usePendingRecordIds`; la variable es el id).
 */
export const deleteNotaCreditoMutationKey = ["eliminar-nota-credito"] as const;

/** Todas las variantes del listado en caché (`["credit-notes", "list", filtros]`). */
const LIST_VARIANTS = { queryKey: ["credit-notes", "list"] };

/** Lo que hace falta para devolver la nota a una variante: ella y los ids que iban antes. */
interface RemovedRow {
  queryKey: QueryKey;
  nota: NotaCreditoListRow;
  previousIds: ReadonlySet<number>;
}

/** Filas sin la nota, o `undefined` (no escribir) si no la traen. */
const withoutNota = (rows: NotaCreditoListRow[] | undefined, id: number) =>
  rows?.some((row) => row.id === id) ? rows.filter((row) => row.id !== id) : undefined;

/**
 * Filas con la nota de vuelta tras la última de las que iban antes de ella: las
 * demás pudieron cambiar mientras tanto. `undefined` (no escribir) si la
 * variante no cargó o ya la trae.
 */
const withRestoredNota = (
  rows: NotaCreditoListRow[] | undefined,
  { nota, previousIds }: RemovedRow,
) => {
  if (!rows || rows.some((row) => row.id === nota.id)) return undefined;
  const index = rows.findLastIndex((row) => previousIds.has(row.id)) + 1;
  return [...rows.slice(0, index), nota, ...rows.slice(index)];
};

/**
 * Elimina FÍSICAMENTE una nota de crédito en borrador
 * (`DELETE /finanzas/notas-credito/{id}/`).
 *
 * No es baja lógica: el registro desaparece de la base de datos. El backend solo
 * lo permite sobre notas en `Borrador` —una `Emitida` responde 400 pidiendo
 * cancelarla primero—, que por definición nunca tocaron ninguna cuenta por
 * cobrar. La acción existe porque cancelar un borrador equivocado dejaría un
 * documento `Cancelada` sin ningún valor contable acumulándose en el listado
 * para siempre; el `estatus` del renglón es lo que gatea la acción en la UI, y
 * el diálogo de confirmación advierte que es permanente.
 *
 * Optimista de BORRADO (a diferencia de la cancelación, que marca la fila):
 * mismo patrón que cualquier `useDelete*` del proyecto — cancelar consultas en
 * vuelo, quitar la fila, revertir en `onError`, invalidar en `onSettled`—, pero
 * sobre TODAS las variantes en caché (el listado lleva sus filtros en la llave)
 * y con dos diferencias:
 * - No cancela la PRIMERA carga de una variante (un filtro recién elegido): se
 *   quedaría sin cargar hasta que respondiera el DELETE. Cualquier lectura en
 *   curso pudo traer la nota antes de que se borrara: tras el éxito, también se
 *   le quita al llegar.
 * - Si falla, devuelve SOLO esta nota, a su lugar y donde falte. Reponer la
 *   lista entera desharía lo que otra acción cambió mientras tanto. Con un `404`
 *   no la devuelve: ya no existe.
 *
 * Un borrador nunca modificó ningún saldo: `onSettled` refresca solo las notas
 * y el desglose de la factura, que las lista (`invalidateCreditNoteQueries`,
 * `document`).
 *
 * El error se normaliza con `parseNotaCreditoError` —igual que en
 * `useEmitirNotaCredito`— y no con `extractErrorMessage`: el listado puede estar
 * rancio (otra pestaña, otro usuario) y el DELETE caer sobre una nota que ya se
 * emitió. Ese rechazo llega como lista de nivel superior,
 * `["No se puede eliminar una nota de crédito emitida. Cancelela primero."]`,
 * una forma de DRF que `extractErrorMessage` (que solo lee `{ error: string }`)
 * no desenvuelve, dejando al usuario con un "Request failed with status code
 * 400" en vez del motivo real y de qué hacer al respecto.
 */
export const deleteNotaCreditoMutationOptions = (queryClient: QueryClient) =>
  mutationOptions({
    mutationKey: deleteNotaCreditoMutationKey,
    mutationFn: (id: number) => deleteNotaCredito(id),
    onMutate: async (id) => {
      await queryClient.cancelQueries({
        ...LIST_VARIANTS,
        predicate: (query) => query.state.data !== undefined,
      });
      const removed: RemovedRow[] = [];
      for (const [queryKey, rows = []] of
        queryClient.getQueriesData<NotaCreditoListRow[]>(LIST_VARIANTS)) {
        const index = rows.findIndex((row) => row.id === id);
        if (index === -1) continue;
        const previousIds = new Set(rows.slice(0, index).map((row) => row.id));
        removed.push({ queryKey, nota: rows[index], previousIds });
      }
      queryClient.setQueriesData<NotaCreditoListRow[]>(LIST_VARIANTS, (old) =>
        withoutNota(old, id),
      );

      return { removed };
    },
    onError: (err, _id, context) => {
      if (!isNotFoundError(err)) {
        context?.removed.forEach((removedRow) => {
          queryClient.setQueryData<NotaCreditoListRow[]>(removedRow.queryKey, (old) =>
            withRestoredNota(old, removedRow),
          );
        });
      }
      logUnexpectedError(err);
      // Solo `messages` — no se cae a `parsed.formError`: cuando el parser no
      // extrae ningún mensaje, ese campo trae un genérico redactado para el ALTA
      // ("Error al registrar la nota de crédito") o el propio texto de axios, y
      // ninguno de los dos describe un borrado.
      const parsed = parseNotaCreditoError(err);
      toast.error(
        parsed.messages.length > 0
          ? parsed.messages.join("\n")
          : "Error al eliminar la nota de crédito",
      );
    },
    onSettled: () => invalidateCreditNoteQueries(queryClient, "document"),
    onSuccess: (_data, id) => {
      // Las variantes que cargaron durante el DELETE pudieron traerla, y las que
      // aún se están leyendo, también: `invalidateQueries` no reinicia una carga
      // sin datos ni la de una variante que ya no está en pantalla.
      queryClient.setQueriesData<NotaCreditoListRow[]>(LIST_VARIANTS, (old) =>
        withoutNota(old, id),
      );
      for (const { queryKey, state, promise } of
        queryClient.getQueryCache().findAll(LIST_VARIANTS)) {
        if (state.fetchStatus === "idle") continue;
        const removeWhenLoaded = () =>
          queryClient.setQueryData<NotaCreditoListRow[]>(queryKey, (old) => withoutNota(old, id));
        promise?.then(removeWhenLoaded, () => undefined);
      }
      toast.success("Borrador eliminado correctamente");
    },
  });

/** Hook de `deleteNotaCreditoMutationOptions` (ahí el detalle). */
export const useDeleteNotaCredito = () => {
  const queryClient = useQueryClient();
  return useMutation(deleteNotaCreditoMutationOptions(queryClient));
};
