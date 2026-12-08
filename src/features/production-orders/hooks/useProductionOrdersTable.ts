import { keepPreviousData } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { useServerTable } from "@/src/hooks/useServerTable";
import { pageNumberAdapter } from "@/src/utils/serverListAdapters";
import { getOrderStatusSummary, getProductionOrdersPage } from "@/src/features/manufacturing/services/actions";
import type { ProductionOrderListItem } from "../interfaces/production-order.interface";
import {
  PRODUCTION_ORDERS_TABLES,
  productionOrderListRequest,
  productionOrdersTableKey,
  type ProductionOrderTab,
} from "../constants/productionOrdersTable";

// A nivel de módulo: una referencia estable entre renders.
const productionOrdersAdapter = pageNumberAdapter<ProductionOrderListItem>();

/**
 * Listado de OP en MODO SERVIDOR (EC-1047): `page`/`page_size`, búsqueda, orden
 * y estatus en la URL. Su llave cuelga de `["production-orders"]` sin tocar la
 * entrada exacta de ese prefijo, que sigue siendo el arreglo plano de los demás
 * consumidores (TimeTracking, el selector de OP de SM).
 */
export const useProductionOrdersTable = (tab: ProductionOrderTab) =>
  useServerTable({
    definition: PRODUCTION_ORDERS_TABLES[tab],
    queryKey: productionOrdersTableKey(tab),
    queryFn: (params) => getProductionOrdersPage(productionOrderListRequest(tab, params)),
    adapter: productionOrdersAdapter,
    toastId: "production-orders-table-refetch-error",
    refetchErrorMessage: "No se pudieron actualizar las órdenes de producción. Se muestran los datos anteriores.",
    loadErrorMessage: "No se pudieron cargar las órdenes de producción.",
    refetchOnMount: "always",
  });

/** Conteos de las pestañas (`resumen/` de OP) con los criterios de la tabla. */
export const useProductionOrdersSummary = (params: Readonly<Record<string, string | number>>) =>
  useGuardedQuery(
    {
      queryKey: ["production-orders", "resumen", params],
      queryFn: () => getOrderStatusSummary("op", params),
      placeholderData: keepPreviousData,
      refetchOnMount: "always",
    },
    { toastId: "production-orders-resumen-refetch-error" },
  );
