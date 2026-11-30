import type { WmsCancelDialogContent } from "@/src/features/wms-cancellations/components/WmsCancelDialog";
import { mergeCachedRecord, patchCachedRowById } from "@/src/utils/cachedRows";
import type { WmsCancelAction } from "@/src/features/wms-cancellations/hooks/useWmsCancelMutation";
import { packingDetailQueryKey } from "../constants/packingQueryKeys";
import { PACKINGS_KEY } from "../constants/packingsTable";
import { cancelPacking } from "../services/actions";
import type { Packing, PackingListItem } from "../interfaces/packing.interface";

/** ¿El embarque está cancelado? */
export const isPackingCancelled = (packing: Pick<Packing, "estado">): boolean => packing.estado === "CANCELADO";

/** Candado por embarque. */
export const cancelPackingMutationKey = (packingId: number) => ["cancelar-packing", packingId] as const;

/**
 * Cancelar un embarque (EC-945). La respuesta es el `PackingSerializer`, la
 * forma del detalle por id (`["packing-detail", id]`), donde se fusiona. La fila
 * del listado es otra forma (`?vista=lista`, con `piezas`, que la respuesta no
 * trae): de ella solo se escribe `estado`.
 */
export const packingCancelAction = (packingId: number): WmsCancelAction<Packing> => ({
  mutationKey: cancelPackingMutationKey(packingId),
  run: (motivo) => cancelPacking({ id: packingId, motivo }),
  applyResult: async (queryClient, packing) => {
    if (packing?.id !== packingId) return;
    if (packing.estado !== undefined) {
      await patchCachedRowById<PackingListItem>(queryClient, PACKINGS_KEY, packingId, (row) => ({
        ...row,
        estado: packing.estado,
      }));
    }
    await mergeCachedRecord(queryClient, packingDetailQueryKey(packingId), packingId, { ...packing });
  },
  successMessage: (packing) => `Embarque ${packing?.folio || `#${packingId}`} cancelado`,
  fallbackErrorMessage: "Error al cancelar el embarque",
});

/** Texto del diálogo de "Cancelar embarque". */
export const packingCancelDialogContent = (
  packing: Pick<Packing, "id" | "folio">,
): WmsCancelDialogContent<Packing> => ({
  action: packingCancelAction(packing.id),
  title: "Cancelar embarque",
  description: `El embarque ${packing.folio || `#${packing.id}`} quedará cancelado y su surtido volverá a quedar por empacar. No mueve inventario.`,
  submitLabel: "Cancelar embarque",
  pendingLabel: "Cancelando…",
  motivoPlaceholder: "Explica por qué se cancela el embarque",
});
