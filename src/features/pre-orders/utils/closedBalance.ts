import { isPurchaseOrderBalanceClosed } from "@/src/features/purchase-orders/constants/purchaseOrderStatus";
import type { PreOrderLineAvance, PreOrderPurchaseOrderRef, PurchaseNeed } from "../interfaces/pre-order.interface";

/** ¿La OC está en la lista de la pre-orden y tiene el saldo cerrado? */
const hasClosedBalance = (
  ordenCompraId: number | null | undefined,
  ordenes: readonly PreOrderPurchaseOrderRef[],
): boolean => {
  const oc = ordenes.find(({ id }) => id === ordenCompraId);
  return oc !== undefined && isPurchaseOrderBalanceClosed({ estatus: Number(oc.estatus), saldo_cerrado: oc.saldo_cerrado });
};

/**
 * ¿A la necesidad no se le asignó nada de una OC con el saldo cerrado? Al cerrar
 * el saldo, el backend la deja `recibida` con `cantidad = cantidad_recibida`
 * (EC-1169). No significa que el material no llegara: pudo rechazarse o irse a
 * otra necesidad más urgente. Si falta algún dato, `false`.
 */
export const isNeedWithoutAssignedMaterial = (
  need: Pick<PurchaseNeed, "estatus" | "cantidad" | "cantidad_recibida" | "orden_compra">,
  ordenes: readonly PreOrderPurchaseOrderRef[],
): boolean =>
  need.estatus === "recibida" &&
  need.cantidad === 0 &&
  need.cantidad_recibida === 0 &&
  hasClosedBalance(need.orden_compra, ordenes);

/** La misma regla en el avance de un renglón de resurtido, que sale de su última necesidad. */
export const isLineWithoutAssignedMaterial = (
  avance: PreOrderLineAvance | null | undefined,
  ordenes: readonly PreOrderPurchaseOrderRef[],
): boolean =>
  avance?.estado === "recibido" &&
  avance.cantidad_recibida === 0 &&
  hasClosedBalance(avance.orden_compra, ordenes);
