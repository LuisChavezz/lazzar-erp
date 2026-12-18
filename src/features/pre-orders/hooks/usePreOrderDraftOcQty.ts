"use client";

import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { getPurchaseOrder } from "@/src/features/purchase-orders/services/actions";
import type { PreOrderPurchaseOrderRef } from "../interfaces/pre-order.interface";
import { type DraftOcQty, sumDraftOcQty } from "../utils/draftOcQty";

/** Estatus 1 = Borrador: la OC existe pero aún no se autoriza ni se envía. */
export const isDraftOc = (oc: PreOrderPurchaseOrderRef) => Number(oc.estatus) === 1;

/**
 * Cantidad por material + color que ya está capturada en OC en BORRADOR de la
 * pre-orden. El backend solo cuenta como "en camino" (`en_transito`) lo de OC
 * autorizadas, así que sin esto un material ya pedido en borrador se vería
 * como "falta pedir". Lee el detalle de cada OC borrador (suelen ser 1–2). Se
 * consulta con `draftOcQtyOf`.
 */
export const usePreOrderDraftOcQty = (ordenes: PreOrderPurchaseOrderRef[]): DraftOcQty => {
  const ids = ordenes.filter(isDraftOc).map((oc) => oc.id).sort((a, b) => a - b);
  const { data } = useGuardedQuery(
    {
      queryKey: ["purchase-orders", "pre-orden-borradores", ids],
      queryFn: async () => sumDraftOcQty(await Promise.all(ids.map((id) => getPurchaseOrder(id)))),
      enabled: ids.length > 0,
    },
    { toastId: "pre-orden-oc-borrador-refetch-error" },
  );
  return data ?? {};
};
