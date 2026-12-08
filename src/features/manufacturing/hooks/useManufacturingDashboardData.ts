import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { fetchAllServerListRows, pageNumberAdapter } from "@/src/utils/serverListAdapters";
import type { ProductionOrderListItem } from "@/src/features/production-orders/interfaces/production-order.interface";
import { PRODUCTION_ORDER_STATUS_CODE } from "@/src/features/production-orders/constants/productionOrderStatus";
import { getOrderStatusSummary, getProductionOrdersPage } from "../services/actions";
import type { OrderSummarySection } from "../interfaces/orderStatusSummary.interface";

/**
 * Datos del dashboard de Producción (EC-1047): el `resumen/` por estatus de
 * cada sección y dos páginas cortas de OPs, en vez de los cuatro listados
 * completos.
 *
 * LLAVES bajo el prefijo del listado de su sección (`["embroidery-orders",
 * "resumen"]`…): cada alta, cancelación o cambio de estatus de OP, OB, OR u
 * OCM ya invalida ese prefijo, así que el dashboard se refresca con las mismas
 * invalidaciones, sin un mecanismo aparte. Las escrituras de EC-927
 * (`patchCachedRowById` sobre el prefijo) no tocan el resumen (no es una
 * lista) y sí corrigen la fila en las páginas de OPs.
 *
 * GATING: cada hook se llama solo desde un componente que se monta con el
 * permiso de lectura de su sección (`R-PRODUCCION-OP`, `-OB`, `-OR`, `-CM`),
 * el mismo que pide el backend: sin permiso no sale la petición.
 *
 * `refetchOnMount: "always"`: estas llaves ya no son las de los listados, así
 * que el "Actualizar" de una lista (un `refetch()` de su llave exacta) no las
 * toca. Sin esto, al volver de la lista el dashboard enseñaría cifras de hasta
 * `staleTime` atrás que contradicen lo que se acaba de ver. Son respuestas de
 * ~1 KB, como los KPIs de OP y el embudo de oportunidades.
 */

const SECTION_LIST_PREFIX: Record<OrderSummarySection, string> = {
  op: "production-orders",
  ob: "embroidery-orders",
  or: "reflective-orders",
  ocm: "corte-manga-orders",
};

const SECTION_LABEL: Record<OrderSummarySection, string> = {
  op: "órdenes de producción",
  ob: "órdenes de bordado",
  or: "órdenes de reflejante",
  ocm: "órdenes de corte de manga",
};

export const orderStatusSummaryKey = (section: OrderSummarySection) =>
  [SECTION_LIST_PREFIX[section], "resumen"] as const;

/** `GET …/resumen/` de la sección, sin filtros. */
export const useOrderStatusSummary = (section: OrderSummarySection) =>
  useGuardedQuery(
    {
      queryKey: orderStatusSummaryKey(section),
      queryFn: () => getOrderStatusSummary(section),
      refetchOnMount: "always",
    },
    {
      toastId: `manufacturing-dashboard-${section}-resumen-refetch-error`,
      errorMessage: `No se pudieron actualizar las cifras de ${SECTION_LABEL[section]}.`,
    },
  );

/** Cuántas OPs muestra "Últimas órdenes". */
export const RECENT_PRODUCTION_ORDERS = 5;

const DASHBOARD_OPS_PREFIX = ["production-orders", "dashboard"] as const;

/**
 * Las OPs más recientes: la primera página del listado con su orden por
 * omisión (`-fecha_inicio, -op_id`), el mismo que aplicaba el dashboard sobre
 * la lista completa.
 */
export const useRecentProductionOrders = () =>
  useGuardedQuery(
    {
      queryKey: [...DASHBOARD_OPS_PREFIX, "recientes"],
      queryFn: async (): Promise<ProductionOrderListItem[]> =>
        (await getProductionOrdersPage({ page: 1, page_size: RECENT_PRODUCTION_ORDERS })).results,
      refetchOnMount: "always",
    },
    {
      toastId: "manufacturing-dashboard-recent-ops-refetch-error",
      errorMessage: "No se pudieron actualizar las últimas órdenes de producción.",
    },
  );

/** Máximo de `page_size` del listado de OPs. */
const OP_MAX_PAGE_SIZE = 200;

/**
 * TODAS las OPs detenidas (`estatus_op=6`), las "alertas" del panel lateral,
 * en el orden del listado. Recorre las páginas que hagan falta. Se pide en
 * paralelo con los resúmenes (solo con `R-PRODUCCION-OP`), y el panel se pinta
 * solo si trae filas: así nunca sale vacío aunque el `resumen/` y esta lista
 * se hayan leído en momentos distintos.
 */
export const useStoppedProductionOrders = () =>
  useGuardedQuery(
    {
      queryKey: [...DASHBOARD_OPS_PREFIX, "detenidas"],
      queryFn: () =>
        fetchAllServerListRows({
          queryFn: getProductionOrdersPage,
          adapter: pageNumberAdapter<ProductionOrderListItem>(),
          criteria: { estatus_op: String(PRODUCTION_ORDER_STATUS_CODE.STOPPED) },
          pageSize: OP_MAX_PAGE_SIZE,
        }),
      refetchOnMount: "always",
    },
    {
      toastId: "manufacturing-dashboard-stopped-ops-refetch-error",
      errorMessage: "No se pudieron actualizar las órdenes detenidas.",
    },
  );
