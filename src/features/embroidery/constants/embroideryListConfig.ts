import type { WorkOrderListConfig } from "@/src/features/work-order-avances/constants/workOrderListTable";

/**
 * Órdenes de bordado en MODO SERVIDOR (EC-1047). En curso: 1 Sin trabajar a
 * 6 Detenido; Terminadas: 7 Finalizado y 8 Cancelado (`isTerminalStatus`).
 */
export const EMBROIDERY_LIST_CONFIG: WorkOrderListConfig = {
  statusParam: "estatus_bordado",
  tabStatuses: { curso: ["1", "2", "3", "4", "5", "6"], terminadas: ["7", "8"] },
  folioField: "folio_bordado",
  cobertura: true,
  operador: false,
  sucursal: false,
  proveedor: true,
};

export const EMBROIDERY_ORDERS_KEY = ["embroidery-orders"] as const;
