import type { PreOrderTab } from "./preOrdersTable";

/**
 * Llaves bajo `["pre-orders"]`: invalidar ese prefijo refresca tabla, conteos y
 * badge.
 *
 * Viven aparte de `preOrdersTable` (la definición de la tabla en modo servidor)
 * porque el badge del menú lateral, que se carga en todas las rutas de (Main),
 * solo necesita la llave de los conteos: importarla desde ahí arrastraba
 * `serverTableParams` al shell (EC-1050).
 */
export const PRE_ORDERS_KEY = ["pre-orders"] as const;
export const preOrdersTableKey = (tab: PreOrderTab) => [...PRE_ORDERS_KEY, "tabla", tab] as const;
export const preOrdersResumenKey = (params: Readonly<Record<string, string>>) =>
  [...PRE_ORDERS_KEY, "resumen-estatus", params] as const;
export const preOrderDetailQueryKey = (id: number | null) =>
  [...PRE_ORDERS_KEY, "detail", id] as const;
export const preOrderByPedidoQueryKey = (pedidoId: number | null) =>
  [...PRE_ORDERS_KEY, "by-pedido", pedidoId] as const;
export const preOrderHistoryQueryKey = (id: number) =>
  [...PRE_ORDERS_KEY, "history", id] as const;
