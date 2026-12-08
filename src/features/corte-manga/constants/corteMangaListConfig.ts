import type { WorkOrderListConfig } from "@/src/features/work-order-avances/constants/workOrderListTable";

/**
 * Órdenes de corte de manga en MODO SERVIDOR (EC-1047). En curso: 1 Pendiente
 * a 4 Revisión y 6 Detenido; Terminadas: 5 Finalizado y 7 Cancelado. Sin
 * cobertura (el backend no la calcula para OCM).
 */
export const CORTE_MANGA_LIST_CONFIG: WorkOrderListConfig = {
  statusParam: "estatus_corte",
  tabStatuses: { curso: ["1", "2", "3", "4", "6"], terminadas: ["5", "7"] },
  folioField: "folio_ocm",
  cobertura: false,
  operador: true,
  sucursal: true,
  proveedor: false,
};

export const CORTE_MANGA_ORDERS_KEY = ["corte-manga-orders"] as const;
