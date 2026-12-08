import { v1_api } from "@/src/api/v1.api";
import type { ProductionOrderListItem } from "@/src/features/production-orders/interfaces/production-order.interface";
import type { PaginatedListResponse } from "@/src/utils/serverListAdapters";
import type { OrderStatusSummary, OrderSummarySection } from "../interfaces/orderStatusSummary.interface";

const SUMMARY_PATHS: Record<OrderSummarySection, string> = {
  op: "/produccion/orden-produccion/resumen/",
  ob: "/produccion/orden-bordado/resumen/",
  or: "/produccion/orden-reflejante/resumen/",
  ocm: "/produccion/orden-corte-manga/resumen/",
};

/**
 * Conteo por estatus de la sección. Sin `params`, todo lo que ve el usuario (el
 * dashboard); con ellos, los mismos filtros del listado salvo el de estatus
 * (los listados de OB, OR y OCM, EC-1047). Un parámetro no soportado da 400.
 */
export const getOrderStatusSummary = async (
  section: OrderSummarySection,
  params: Readonly<Record<string, string | number>> = {},
): Promise<OrderStatusSummary> => {
  const response = await v1_api.get<OrderStatusSummary>(SUMMARY_PATHS[section], { params });
  return response.data;
};

/**
 * Una página del listado de OPs. Con `page`/`page_size` el backend pagina
 * (`{ count, next, previous, results }`, máximo 200 por página); el orden es
 * el suyo por omisión, `-fecha_inicio, -op_id`. Lo usan el dashboard y el
 * listado de OP en modo servidor (EC-1047); `estatus_op` admite varios valores
 * separados por coma y nada fuera de la lista blanca del backend (EC-1063).
 */
export const getProductionOrdersPage = async (
  params: Record<string, string | number>,
): Promise<PaginatedListResponse<ProductionOrderListItem>> => {
  const response = await v1_api.get<PaginatedListResponse<ProductionOrderListItem>>(
    "/produccion/orden-produccion/",
    { params },
  );
  return response.data;
};
