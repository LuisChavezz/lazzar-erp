import { PURCHASE_ORDER_STATUS } from "@/src/features/purchase-orders/constants/purchaseOrderStatus";
import type { PurchaseNeedGroup } from "./normalizeNeedGroup";

/**
 * ¿Se sabe que TODAS las necesidades enviadas siguen en las OC de la respuesta?
 * Solo con varias OC (con una, la vista se va a su detalle) y todas en Borrador,
 * como nacen. El reenvío de un alta las trae en su estado actual: si alguna se
 * canceló o se editó, parte de las necesidades pudo volver a pendiente y la
 * respuesta no dice cuáles.
 */
export const allNeedsStillOrdered = (orders: readonly { estatus: number }[]): boolean =>
  orders.length > 1 && orders.every((order) => order.estatus === PURCHASE_ORDER_STATUS.BORRADOR);

/** Los grupos con esas necesidades "En OC"; los demás conservan su referencia. */
export const markNeedsOrdered = (
  groups: PurchaseNeedGroup[],
  needIds: readonly number[],
): PurchaseNeedGroup[] => {
  const ordered = new Set(needIds);
  return groups.map((group) =>
    group.necesidades.some((need) => ordered.has(need.id))
      ? {
          ...group,
          necesidades: group.necesidades.map((need) =>
            ordered.has(need.id) ? { ...need, estatus: "en_oc" } : need,
          ),
        }
      : group,
  );
};
