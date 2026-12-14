import {
  mutationOptions,
  useMutation,
  useQueryClient,
  type Query,
  type QueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import toast from "react-hot-toast";
import { deleteCuentaPorPagar } from "../services/actions";
import {
  parseCuentaPorPagarActionError,
  type ParsedCuentaPorPagarError,
} from "../utils/parseCuentaPorPagarError";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import type { CuentaPorPagar } from "../interfaces/accounts-payable.interface";
import { cuentaPorPagarDetailKey } from "./useCuentaPorPagarDetail";

/**
 * useDeleteCuentaPorPagar
 *
 * Elimina FÍSICAMENTE una cuenta por pagar (`DELETE /finanzas/cuentas-por-pagar/{id}/`).
 *
 * Optimista de BORRADO, mismo patrón que `useDeleteNotaCredito`: cancelar
 * consultas en vuelo, quitar la fila, devolverla en `onError`, invalidar en
 * `onSettled`. El recorte se hace sobre TODOS los ARREGLOS bajo el prefijo
 * `["cuentas-por-pagar"]`: las variantes del listado (`[…, "list", params]`) y
 * los selectores de `payments` (`[…, proveedorId]`). El detalle
 * (`[…, "detail", id]`) es un objeto y no se toca, ni tampoco una consulta sin
 * datos (selector deshabilitado): el updater devuelve `undefined` y TanStack no
 * escribe nada.
 *
 * Si falla, la fila vuelve SOLO a los arreglos de donde salió y en su lugar (no
 * se restaura una instantánea completa, que borraría lo que una relectura trajo
 * mientras tanto). Un `404` no la devuelve: la cuenta ya no existe.
 *
 * ERRORES. Se normalizan con `parseCuentaPorPagarError` y NO con
 * `extractErrorMessage`, que no desenvuelve la lista de DRF en que llegan:
 *  - 400 (`kind: "validation"`): la cuenta tiene pagos aplicados —el listado
 *    puede estar rancio—. La fila vuelve y el mensaje dice qué hacer.
 *  - 409 (`kind: "conflict"`): otra operación tenía bloqueados la cuenta o sus
 *    pagos. La fila vuelve y el mismo `mutate(id)` puede reintentarse tal cual.
 *    Sin toast: el consumidor muestra el motivo en el diálogo que sigue abierto.
 * `onServerError` entrega el error normalizado para que la UI ofrezca la
 * afordancia que corresponde a cada `kind`.
 *
 * `onSettled` invalida el prefijo completo —el selector de Pagos incluido— menos,
 * tras un borrado exitoso, el detalle de la cuenta borrada: releerlo daría un
 * `404` que los diálogos leerían como "ya no existe" encima del aviso de éxito.
 * Invalida también `["pagos"]`: el backend permite el borrado cuando
 * la cuenta solo tiene pagos en `Borrador` o `Cancelado`, y las líneas de esos
 * pagos que apuntaban a ella se borran EN CASCADA — el `pago_detalles` que el
 * listado de pagos haya cacheado queda obsoleto.
 */
/**
 * Llave del borrado: con ella el listado lee de la `MutationCache` qué cuentas
 * tienen un borrado en vuelo (`usePendingRecordIds`), aunque la vista se haya
 * remontado y su candado de fila esté vacío.
 */
export const deleteCuentaPorPagarMutationKey = ["delete-cuenta-por-pagar"] as const;

/** Una consulta bajo el prefijo que guarda un ARREGLO de cuentas (listado o selector de Pagos). */
const holdsRows = (query: Query): boolean => Array.isArray(query.state.data);

const ROW_QUERIES = { queryKey: ["cuentas-por-pagar"], predicate: holdsRows };

/** De qué arreglo salió la cuenta y detrás de qué filas, para devolverla a su lugar. */
interface RemovedRow {
  queryKey: QueryKey;
  cuenta: CuentaPorPagar;
  previousIds: ReadonlySet<number>;
}

const withoutCuenta = (rows: unknown, id: number) =>
  Array.isArray(rows) && rows.some((row: CuentaPorPagar) => row.id === id)
    ? (rows as CuentaPorPagar[]).filter((row) => row.id !== id)
    : undefined;

const withRestoredCuenta = (rows: unknown, { cuenta, previousIds }: RemovedRow) => {
  if (!Array.isArray(rows)) return undefined;
  const current = rows as CuentaPorPagar[];
  if (current.some((row) => row.id === cuenta.id)) return undefined;
  const index = current.findLastIndex((row) => previousIds.has(row.id)) + 1;
  return [...current.slice(0, index), cuenta, ...current.slice(index)];
};

interface DeleteCuentaPorPagarOptions {
  onServerError?: (parsed: ParsedCuentaPorPagarError) => void;
  /**
   * ¿El diálogo de confirmación de ESTA cuenta sigue abierto? Se consulta en el
   * momento del error. Solo entonces un 409 omite el toast, porque el diálogo
   * lo pinta junto a "Reintentar"; si el usuario ya lo cerró, el toast es la
   * única forma de enterarse de que la cuenta no se eliminó. Sin la opción, el
   * 409 siempre avisa por toast.
   */
  isConflictShownInDialog?: (id: number) => boolean;
}

/** Las opciones del borrado, aparte del hook para probarlas con un `QueryClient` real. */
export const deleteCuentaPorPagarMutationOptions = (
  queryClient: QueryClient,
  { onServerError, isConflictShownInDialog }: DeleteCuentaPorPagarOptions = {},
) =>
  mutationOptions({
    mutationKey: deleteCuentaPorPagarMutationKey,
    mutationFn: (id: number) => deleteCuentaPorPagar(id),
    onMutate: async (id) => {
      await queryClient.cancelQueries(ROW_QUERIES);
      const removed: RemovedRow[] = [];
      for (const [queryKey, rows] of queryClient.getQueriesData<CuentaPorPagar[]>(ROW_QUERIES)) {
        const index = rows?.findIndex((row) => row.id === id) ?? -1;
        if (!rows || index === -1) continue;
        const previousIds = new Set(rows.slice(0, index).map((row) => row.id));
        removed.push({ queryKey, cuenta: rows[index], previousIds });
      }
      queryClient.setQueriesData(ROW_QUERIES, (old: unknown) => withoutCuenta(old, id));

      return { removed };
    },
    onError: (err, id, context) => {
      if (!isNotFoundError(err)) {
        context?.removed.forEach((removedRow) => {
          queryClient.setQueryData(removedRow.queryKey, (old: unknown) =>
            withRestoredCuenta(old, removedRow),
          );
        });
      }
      console.error(err);

      // Sin respuesta (`unconfirmed`) la cuenta pudo eliminarse: el aviso manda
      // a revisar el listado, que `onSettled` relee.
      const parsed = parseCuentaPorPagarActionError(err, "delete");
      onServerError?.(parsed);

      // Un 409 con el diálogo de ESTA cuenta abierto NO lleva toast: el diálogo
      // ya pinta el motivo junto a "Reintentar" y el toast solo duplicaba el
      // mensaje. Si el usuario lo cerró antes de la respuesta, el toast sí sale:
      // la fila acaba de reaparecer y nada más explicaría por qué. El 400 y los
      // errores inesperados cierran el diálogo, y ahí el toast es la única voz.
      if (parsed.kind === "conflict" && isConflictShownInDialog?.(id)) return;

      toast.error(
        parsed.messages.length > 0
          ? parsed.messages.join("\n")
          : parsed.formError ?? "Error al eliminar la cuenta por pagar",
      );
    },
    // Las invalidaciones NO se devuelven: si `onSettled` retorna la promesa,
    // `mutateAsync` no resuelve ni rechaza hasta que termina el refetch, y el
    // diálogo de la vista (que decide cerrarse o pintar "Reintentar" con ese
    // resultado) reaccionaba ~1 s tarde. La fila ya salió o ya volvió por el
    // optimista, así que el refetch puede correr en segundo plano.
    onSettled: (_data, error, id) => {
      const deletedDetail = cuentaPorPagarDetailKey(id);
      void queryClient.invalidateQueries({
        queryKey: ["cuentas-por-pagar"],
        predicate: (query) =>
          error !== null ||
          !deletedDetail.every((part, index) => query.queryKey[index] === part),
      });
      void queryClient.invalidateQueries({ queryKey: ["pagos"] });
    },
    onSuccess: () => {
      toast.success("Cuenta por pagar eliminada correctamente");
    },
  });

export const useDeleteCuentaPorPagar = (
  onServerError?: (parsed: ParsedCuentaPorPagarError) => void,
  options: Omit<DeleteCuentaPorPagarOptions, "onServerError"> = {},
) => {
  const queryClient = useQueryClient();
  return useMutation(
    deleteCuentaPorPagarMutationOptions(queryClient, { ...options, onServerError }),
  );
};
