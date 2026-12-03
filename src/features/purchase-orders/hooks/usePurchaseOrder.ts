import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { isNotFoundOrForbiddenError } from "@/src/utils/drfWriteErrors";
import { getPurchaseOrder } from "../services/actions";
import { PurchaseOrderDetail } from "../interfaces/purchase-order.interface";

/**
 * Opciones de query compartidas para obtener una orden de compra por id —
 * usadas por este hook y también por mutaciones que necesitan la MISMA
 * orden (enviar correo, descargar PDF). Esas mutaciones las usan con
 * `staleTime: 0`: NO reutilizan el cache, porque dependen del `estatus` real
 * (guarda del correo, marca de cancelado del PDF); comparten la llave para que
 * el GET fresco también actualice el detalle cacheado.
 */
export const purchaseOrderQueryOptions = (id: number) => ({
  queryKey: ["purchase-orders", id] as const,
  queryFn: () => getPurchaseOrder(id),
});

/**
 * Recupera una orden de compra individual (incluyendo su `detalle`) desde
 * `GET /compras/ordenes/{id}/`.
 *
 * @param id      Identificador de la orden. Si es `null` la consulta queda
 *                deshabilitada (útil mientras no se ha seleccionado una orden).
 * @param enabled Permite diferir la petición hasta que se necesite, por
 *                ejemplo al abrir el diálogo de detalle.
 *
 * No expone el `isError` crudo (ver `useGuardedQuery`): las mutaciones de
 * compras invalidan `["purchase-orders"]` con la página o el diálogo abiertos,
 * y un refetch fallido conserva la orden y avisa por toast. Un 404/403 es
 * definitivo (`isUnavailable`): la orden se eliminó o ya no es visible, y no se
 * muestra la copia anterior. Mismo criterio que la edición de la orden.
 */
export const usePurchaseOrder = (id: number | null, enabled = true) => {
  const {
    data: purchaseOrder,
    isLoading,
    isInitialError,
    isDefinitiveError,
    error,
    refetch,
    isFetching,
  } = useGuardedQuery<PurchaseOrderDetail>(
    {
      ...purchaseOrderQueryOptions(id as number),
      enabled: enabled && id != null,
    },
    {
      toastId: "purchase-order-refetch-error",
      errorMessage: "No se pudo actualizar la orden de compra. Mostrando datos anteriores.",
      isDefinitiveError: isNotFoundOrForbiddenError,
    },
  );

  return {
    purchaseOrder,
    isLoading,
    isInitialError,
    isUnavailable: isDefinitiveError,
    error,
    refetch,
    isFetching,
  };
};
