import { almacenPreseleccionado } from "@/src/features/purchase-orders/utils/purchaseOrderDelivery";
import type {
  ReceiptOnboardingPurchaseOrder,
  ReceiptOnboardingWarehouse,
} from "../interfaces/receipt-onboarding.interface";

type Warehouse = Pick<ReceiptOnboardingWarehouse, "id_almacen" | "es_producto_terminado">;

/**
 * Cómo se decide el almacén destino de una recepción (o de un encuadre RFID):
 *
 * - `choose`: lo elige el usuario; `initialId` es el propuesto (`0` = ninguno).
 * - `fixed`: queda fijo en `warehouseId`; `reason` explica por qué.
 * - `unavailable`: la orden no se puede recibir en ningún almacén de la
 *   sucursal; `message` explica por qué y el alta queda bloqueada.
 */
export type ReceiptWarehouseRule =
  | { kind: "choose"; initialId: number }
  | { kind: "fixed"; warehouseId: number; reason: string }
  | { kind: "unavailable"; message: string };

export const PURCHASE_PT_WAREHOUSE_REASON =
  "Las compras de producto terminado solo se reciben en PRODUCTO TERMINADO.";

export const PURCHASE_PT_WAREHOUSE_MISSING_MESSAGE =
  "La sucursal de la orden no tiene activo el almacén PRODUCTO TERMINADO (ALM-00): las compras de producto terminado solo se reciben ahí.";

export const PRODUCTION_WAREHOUSE_REASON = "Lo producido entra a PRODUCTO TERMINADO.";

/**
 * El PRODUCTO TERMINADO (`ALM-00`) entre los almacenes ofrecidos, que ya son
 * los de la sucursal de la orden (`almacenesDeSucursal`). Se identifica con
 * `es_producto_terminado` del onboarding, nunca por id, nombre ni
 * `tipo_almacen` (EC-1123). `null` si la sucursal no lo tiene activo.
 */
export const finishedGoodsWarehouse = <W extends Warehouse>(warehouses: readonly W[]): W | null =>
  warehouses.find((w) => w.es_producto_terminado) ?? null;

/**
 * Almacén de una OC. Una de producto terminado (`tipo_compra = PT`) solo se
 * recibe en el ALM-00 de su sucursal (EC-1123): queda fijo ahí aunque la OC
 * traiga otro `almacen_id`, y sin ALM-00 no se puede recibir. Una de materia
 * prima propone el almacén de la OC si está entre los ofrecidos.
 */
export const purchaseOrderWarehouseRule = (
  order: Pick<ReceiptOnboardingPurchaseOrder, "tipo_compra" | "almacen_id">,
  warehouses: readonly Warehouse[],
): ReceiptWarehouseRule => {
  if (order.tipo_compra === "PT") {
    const pt = finishedGoodsWarehouse(warehouses);
    return pt
      ? { kind: "fixed", warehouseId: pt.id_almacen, reason: PURCHASE_PT_WAREHOUSE_REASON }
      : { kind: "unavailable", message: PURCHASE_PT_WAREHOUSE_MISSING_MESSAGE };
  }
  return { kind: "choose", initialId: almacenPreseleccionado(order.almacen_id, warehouses) };
};

/**
 * Almacén de lo recibido de una OP (directa o de maquila): prenda terminada,
 * entra al ALM-00 de la sucursal. Si la sucursal no lo tiene, lo elige el
 * usuario como antes (el backend no lo exige para las OP).
 */
export const productionOrderWarehouseRule = (warehouses: readonly Warehouse[]): ReceiptWarehouseRule => {
  const pt = finishedGoodsWarehouse(warehouses);
  return pt
    ? { kind: "fixed", warehouseId: pt.id_almacen, reason: PRODUCTION_WAREHOUSE_REASON }
    : { kind: "choose", initialId: 0 };
};

/** Almacén con que arranca el formulario según la regla (`0` = ninguno). */
export const ruleInitialWarehouseId = (rule: ReceiptWarehouseRule): number =>
  rule.kind === "fixed" ? rule.warehouseId : rule.kind === "choose" ? rule.initialId : 0;
