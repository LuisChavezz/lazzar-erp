import {
  mutationOptions,
  useMutation,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import toast from "react-hot-toast";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import { deletePoliza } from "../services/actions";
import { parsePolizaError } from "../utils/parsePolizaError";
import type { Poliza } from "../interfaces/poliza.interface";
import { refreshPolizaLists } from "./polizaQueryCache";

/** Llave del borrado: `usePendingPolizaIds` lee de ella las pólizas en vuelo. */
export const deletePolizaMutationKey = ["delete-poliza"] as const;

/** Todas las variantes del listado en caché (`["polizas", "list", filtros]`). */
const LIST_VARIANTS = { queryKey: ["polizas", "list"] };

/** Lo que hace falta para devolver la póliza a una variante: ella y los ids que iban antes. */
interface RemovedRow {
  queryKey: QueryKey;
  poliza: Poliza;
  previousIds: ReadonlySet<number>;
}

/** Filas sin la póliza, o `undefined` (no escribir) si no la traen. */
const withoutPoliza = (rows: Poliza[] | undefined, id: number) =>
  rows?.some((row) => row.id === id) ? rows.filter((row) => row.id !== id) : undefined;

/**
 * Filas con la póliza de vuelta tras la última de las que iban antes de ella:
 * las demás pudieron cambiar mientras tanto. `undefined` (no escribir) si la
 * variante no cargó o ya la trae.
 */
const withRestoredPoliza = (rows: Poliza[] | undefined, { poliza, previousIds }: RemovedRow) => {
  if (!rows || rows.some((row) => row.id === poliza.id)) return undefined;
  const index = rows.findLastIndex((row) => previousIds.has(row.id)) + 1;
  return [...rows.slice(0, index), poliza, ...rows.slice(index)];
};

/**
 * Elimina FÍSICAMENTE una póliza en borrador (`DELETE /finanzas/polizas/{id}/`).
 *
 * Mismo molde que `deleteNotaCreditoMutationOptions`: optimista de BORRADO sobre
 * TODAS las variantes en caché (el listado lleva sus filtros en la llave).
 * - Al empezar no cancela la PRIMERA carga de una variante (un filtro recién
 *   elegido): se quedaría sin cargar hasta que respondiera el DELETE. Al
 *   terminar, `refreshPolizaLists` sí la reinicia, porque pudo salir antes.
 * - Si falla, devuelve SOLO esta póliza, a su lugar y donde falte. Reponer la
 *   lista entera desharía lo que otra acción cambió mientras tanto. Con un `404`
 *   no la devuelve: ya no existe.
 *
 * Solo relee las listas: el detalle de una póliza eliminada respondería `404`.
 *
 * El error se normaliza con `parsePolizaError` y no con `extractErrorMessage`: el
 * rechazo de una póliza ya contabilizada llega como lista de nivel superior,
 * `["No se puede eliminar una póliza contabilizada. Cancelela primero."]`, una
 * forma de DRF que `extractErrorMessage` (que solo lee `{ error: string }`) no
 * desenvuelve.
 */
export const deletePolizaMutationOptions = (queryClient: QueryClient) =>
  mutationOptions({
    mutationKey: deletePolizaMutationKey,
    mutationFn: (id: number) => deletePoliza(id),
    onMutate: async (id) => {
      await queryClient.cancelQueries({
        ...LIST_VARIANTS,
        predicate: (query) => query.state.data !== undefined,
      });
      const removed: RemovedRow[] = [];
      for (const [queryKey, rows = []] of queryClient.getQueriesData<Poliza[]>(LIST_VARIANTS)) {
        const index = rows.findIndex((row) => row.id === id);
        if (index === -1) continue;
        const previousIds = new Set(rows.slice(0, index).map((row) => row.id));
        removed.push({ queryKey, poliza: rows[index], previousIds });
      }
      queryClient.setQueriesData<Poliza[]>(LIST_VARIANTS, (rows) => withoutPoliza(rows, id));

      return { removed };
    },
    onError: (error, _id, context) => {
      if (!isNotFoundError(error)) {
        context?.removed.forEach((removedRow) => {
          queryClient.setQueryData<Poliza[]>(removedRow.queryKey, (rows) =>
            withRestoredPoliza(rows, removedRow),
          );
        });
      }
      console.error(error);
      // Solo `messages` (no se cae a `parsed.formError`), igual que en notas de
      // crédito: cuando el parser no extrae ningún mensaje, ese campo trae un
      // genérico redactado para el ALTA o el propio texto de axios, y ninguno
      // describe un borrado.
      const parsed = parsePolizaError(error);
      toast.error(
        parsed.messages.length > 0 ? parsed.messages.join("\n") : "Error al eliminar la póliza",
      );
    },
    onSuccess: (_data, id) => {
      // Una variante que cargó durante el DELETE pudo traerla.
      queryClient.setQueriesData<Poliza[]>(LIST_VARIANTS, (rows) => withoutPoliza(rows, id));
      toast.success("Borrador de póliza eliminado correctamente");
    },
    onSettled: () => refreshPolizaLists(queryClient),
  });

/** Hook de `deletePolizaMutationOptions` (ahí el detalle). */
export const useDeletePoliza = () => {
  const queryClient = useQueryClient();
  return useMutation(deletePolizaMutationOptions(queryClient));
};
