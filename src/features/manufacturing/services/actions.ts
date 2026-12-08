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

/** Conteo por estatus de la sección, sin filtros: todo lo que ve el usuario. */
export const getOrderStatusSummary = async (section: OrderSummarySection): Promise<OrderStatusSummary> => {
  const response = await v1_api.get<OrderStatusSummary>(SUMMARY_PATHS[section]);
  return response.data;
};

/**
 * Una página del listado de OPs. Con `page`/`page_size` el backend pagina
 * (`{ count, next, previous, results }`, máximo 200 por página); el orden es
 * el suyo por omisión, `-fecha_inicio, -op_id`. `estatus_op` admite un solo
 * valor.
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
