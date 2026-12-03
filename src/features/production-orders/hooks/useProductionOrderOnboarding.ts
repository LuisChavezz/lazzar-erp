import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { getProductionOrderOnboarding } from "@/src/features/production-orders/services/actions";
import type { ProductionOrderOnboarding } from "@/src/features/production-orders/interfaces/production-order.interface";

/** Llave del detalle de una OP; la usan las mutaciones que lo invalidan. */
export const productionOrderOnboardingKey = (opId: number) =>
  ["production-order-onboarding", opId] as const;

/**
 * Detalle de una OP (`GET /produccion/orden-produccion/onboarding/?op_id=`).
 *
 * Mismo contrato que `useEmbroideryOrderDetail`: no expone el `isError` crudo
 * (ver `useGuardedQuery`). El recálculo de consumos, la ruta crítica y el
 * cambio de estatus lo invalidan con la página abierta, y un refetch fallido
 * conserva la orden y avisa por toast. Un `404` es definitivo (`isNotFound`):
 * la OP no existe, se dio de baja o queda fuera de las sucursales del usuario.
 */
export const useProductionOrderOnboarding = (op_id: number) => {
  const { data, isLoading, isInitialError, isDefinitiveError, error } =
    useGuardedQuery<ProductionOrderOnboarding>(
      {
        queryKey: productionOrderOnboardingKey(op_id),
        queryFn: () => getProductionOrderOnboarding(op_id),
        enabled: op_id > 0,
        retry: retryUnlessClientError,
      },
      {
        toastId: "production-order-detail-refetch-error",
        errorMessage: "No se pudo actualizar la orden de producción. Mostrando datos anteriores.",
        isDefinitiveError: isNotFoundError,
      },
    );

  return { data, isLoading, isNotFound: isDefinitiveError, isInitialError, error };
};
