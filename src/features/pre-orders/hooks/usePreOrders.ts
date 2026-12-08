import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import { keepPreviousData } from "@tanstack/react-query";
import { useServerTable } from "@/src/hooks/useServerTable";
import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import {
  getPreOrder,
  getPreOrderHistory,
  getPreOrders,
  getPreOrdersPage,
  getPreOrderStatusSummary,
} from "../services/actions";
import {
  preOrderListRequest,
  preOrdersResumenKey,
  preOrdersTable,
  preOrdersTableKey,
  type PreOrderTab,
} from "../constants/preOrdersTable";
import type { PreOrderListItem } from "../interfaces/pre-order.interface";

/**
 * La pre-orden cambia desde otras sesiones (almacén confirma, compras recibe,
 * otra OP consume material), así que se refresca al montar y al enfocar.
 */
const FRESHNESS = { staleTime: 0, refetchOnWindowFocus: true } as const;

// A nivel de módulo: una referencia estable entre renders.
const preOrdersAdapter = limitOffsetAdapter<PreOrderListItem>();

/**
 * Bandeja en MODO SERVIDOR (EC-1047): búsqueda, orden y página en la URL; la
 * pestaña decide `urgente` o `estatus`. Cada pestaña tiene su llave bajo
 * `["pre-orders"]`, así que las acciones (que invalidan ese prefijo) refrescan
 * tabla, conteos y badge. Se relee al montar, como antes (cambia desde otras
 * sesiones).
 */
export const usePreOrdersTable = (tab: PreOrderTab) =>
  useServerTable({
    definition: preOrdersTable,
    queryKey: preOrdersTableKey(tab),
    queryFn: (params) => getPreOrdersPage(preOrderListRequest(tab, params)),
    adapter: preOrdersAdapter,
    toastId: "pre-orders-table-refetch-error",
    refetchErrorMessage: "No se pudieron actualizar las pre-órdenes. Se muestran los datos anteriores.",
    loadErrorMessage: "No se pudieron cargar las pre-órdenes.",
    refetchOnMount: "always",
    // Como sus conteos: al volver a la pestaña, tabla y conteos se releen juntos.
    refetchOnWindowFocus: true,
  });

/**
 * Conteos de `resumen-estatus/` con `params` (los criterios de la tabla sin
 * orden). Sin criterios es la MISMA entrada que lee el badge del menú lateral
 * (`["pre-orders", "resumen-estatus", {}]`): badge y pestaña Urgentes cuentan
 * igual.
 */
export const usePreOrderStatusSummary = (
  params: Readonly<Record<string, string>>,
  options: { enabled?: boolean; staleTime?: number } = {},
) =>
  useGuardedQuery(
    {
      queryKey: preOrdersResumenKey(params),
      queryFn: () => getPreOrderStatusSummary(params),
      placeholderData: keepPreviousData,
      enabled: options.enabled ?? true,
      staleTime: options.staleTime ?? 0,
      refetchOnWindowFocus: true,
    },
    { toastId: "pre-orders-resumen-refetch-error" },
  );

export const preOrderDetailQueryKey = (id: number | null) => ["pre-orders", "detail", id] as const;

export const usePreOrderDetail = (id: number | null) => {
  const { data, isLoading, isInitialError, isDefinitiveError, refetch } = useGuardedQuery(
    {
      queryKey: preOrderDetailQueryKey(id),
      queryFn: () => getPreOrder(id as number),
      enabled: id !== null && Number.isInteger(id) && id > 0,
      ...FRESHNESS,
    },
    { toastId: "pre-order-detail-refetch-error", isDefinitiveError: isNotFoundError },
  );
  return { data, isLoading, isInitialError, isDefinitiveError, refetch };
};

/**
 * Pre-orden de UN pedido (`?pedido=`). El detalle de pedidos especiales no
 * trae `pre_orden` (solo el listado), así que la hoja la busca por pedido.
 * `undefined` mientras carga; `null` si el pedido aún no tiene.
 */
export const usePreOrderByPedido = (pedidoId: number | null) => {
  const { data, hasLoaded } = useGuardedQuery(
    {
      queryKey: ["pre-orders", "by-pedido", pedidoId],
      queryFn: () => getPreOrders({ pedido: pedidoId as number }),
      enabled: pedidoId !== null && pedidoId > 0,
      ...FRESHNESS,
    },
    { toastId: "pre-order-by-pedido-refetch-error" },
  );
  if (!hasLoaded) return undefined;
  // La vigente primero: una cancelada solo si no hay otra.
  const list = data ?? [];
  return list.find((p) => p.estatus !== "cancelada") ?? list[0] ?? null;
};

export const usePreOrderHistory = (id: number) => {
  const { data, hasLoaded, isInitialError } = useGuardedQuery(
    { queryKey: ["pre-orders", "history", id], queryFn: () => getPreOrderHistory(id), ...FRESHNESS },
    { toastId: "pre-order-history-refetch-error" },
  );
  return { events: data ?? [], hasLoaded, isInitialError };
};
