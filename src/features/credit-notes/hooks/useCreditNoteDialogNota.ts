import { useDialogSession } from "@/src/hooks/useDialogSession";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import type { NotaCreditoListRow } from "../interfaces/credit-note.interface";
import { notaCreditoDetailOptions } from "./useNotaCreditoDetail";

/** La fila con la que se abre el diálogo y cuándo se cargó su lista. */
interface CreditNoteDialogSeed {
  row: NotaCreditoListRow | undefined;
  /** `dataUpdatedAt` de esa lista. */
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
 *   deja ahí unos minutos): solo se usa si es igual de reciente o más.
 * - `isGone`: su lectura respondió `404`, lo único que dice que la nota ya no
 *   existe. Espera a la lectura de ESTA apertura (`isFetchedAfterMount`): un
 *   `404` anterior, aún en caché, no cierra el diálogo antes de releerla.
 *
 * `id` en `null`: ningún diálogo abierto y la consulta apagada.
 */
export const useCreditNoteDialogNota = (id: number | null, seed: CreditNoteDialogSeed) => {
  const { snapshot } = useDialogSession(id !== null, seed);
  const { data, dataUpdatedAt, isFetchedAfterMount, isDefinitiveError } = useGuardedQuery(
    notaCreditoDetailOptions(id),
    { toastId: "credit-note-dialog-refetch-error", isDefinitiveError: isNotFoundError },
  );

  if (id === null) return { nota: undefined, isGone: false };
  const row = snapshot.row?.id === id ? snapshot.row : undefined;
  const detail = row && dataUpdatedAt < snapshot.updatedAt ? undefined : data;
  return {
    nota: detail ? { ...row, ...detail } : row,
    isGone: isDefinitiveError && isFetchedAfterMount,
  };
};
