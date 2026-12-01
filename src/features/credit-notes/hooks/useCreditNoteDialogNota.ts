import { useDialogRecord } from "@/src/hooks/useDialogRecord";
import type { NotaCreditoListRow } from "../interfaces/credit-note.interface";
import { notaCreditoDetailOptions } from "./useNotaCreditoDetail";

/** La fila con la que se abre el diálogo y cuándo se cargó su lista. */
interface CreditNoteDialogSeed {
  row: NotaCreditoListRow | undefined;
  /** `dataUpdatedAt` de esa lista; `0` = no se sabe (aún no ha cargado). */
  updatedAt: number;
}

/**
 * La nota de los diálogos del listado (detalle, emisión y cancelación), leída de
 * `["credit-note-detail", id]` con las reglas de `useDialogRecord`. La fila
 * aporta lo que el detalle no trae: `vendedor` y `vendedor_nombre`. La entrada
 * en caché puede ser anterior a la fila: `fetchFreshNotaCredito` la deja ahí
 * unos minutos.
 *
 * `id` en `null`: ningún diálogo abierto y la consulta apagada.
 */
export const useCreditNoteDialogNota = (id: number | null, seed: CreditNoteDialogSeed) => {
  const { record, isGone } = useDialogRecord(id, {
    options: notaCreditoDetailOptions(id),
    row: seed.row,
    rowUpdatedAt: seed.updatedAt,
    toastId: "credit-note-dialog-refetch-error",
  });
  return { nota: record, isGone };
};
