import { useQuery } from "@tanstack/react-query";
import { useHasLoadedQuery } from "@/src/hooks/useHasLoadedQuery";
import { getEmbroideryOrders } from "../services/actions";
import type { EmbroideryOrder } from "../interfaces/embroidery.interface";

/**
 * Lista las órdenes de bordado (`GET /produccion/orden-bordado/`).
 * Llave `["embroidery-orders"]`.
 *
 * `hasLoaded` distingue una carga inicial fallida (mostrar `ErrorState`) de un
 * refetch fallido con datos en caché (toast + conservar la tabla). Mismo
 * patrón que `useReflectiveOrders`.
 *
 * ORDEN: lo resuelve el backend, que devuelve el listado ya ordenado por
 * `-fecha_inicio, -id` (más reciente primero, con `-id` como desempate
 * estable). El hook conserva ese orden tal cual y no reordena en cliente: el
 * `sort` que antes vivía aquí replicaba exactamente esa misma clave mientras el
 * `queryset` no llevaba `order_by`, así que quedó redundante.
 */
export const useEmbroideryOrders = () => {
  const query = useQuery<EmbroideryOrder[]>({
    queryKey: ["embroidery-orders"],
    queryFn: getEmbroideryOrders,
  });

  const orders = query.data ?? [];

  const { hasLoaded } = useHasLoadedQuery({
    data: query.data,
    isError: query.isError,
    errorUpdatedAt: query.errorUpdatedAt,
    toastId: "embroidery-orders-refetch-error",
  });

  return {
    orders,
    hasLoaded,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
    isFetching: query.isFetching,
  };
};
