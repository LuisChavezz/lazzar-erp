import type { WorkOrderListConfig } from "@/src/features/work-order-avances/constants/workOrderListTable";

/**
 * Órdenes de reflejante en MODO SERVIDOR (EC-1047). En curso: 1 Pendiente a
 * 4 Revisión y 6 Detenido; Terminadas: 5 Finalizado y 7 Cancelado.
 */
export const REFLECTIVE_LIST_CONFIG: WorkOrderListConfig = {
  statusParam: "estatus_reflejante",
  tabStatuses: { curso: ["1", "2", "3", "4", "6"], terminadas: ["5", "7"] },
  folioField: "folio_reflejante",
  cobertura: true,
  operador: true,
  sucursal: false,
  proveedor: false,
};

export const REFLECTIVE_ORDERS_KEY = ["reflective-orders"] as const;
