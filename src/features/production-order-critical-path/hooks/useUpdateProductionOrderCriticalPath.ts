import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { updateProductionOrderCriticalPath } from "../services/actions";
import type {
  CriticalPathUpdateBody,
  ProductionOrderCriticalPath,
} from "../interfaces/production-order-critical-path.interface";
import { productionOrderOnboardingKey } from "@/src/features/production-orders/hooks/useProductionOrderOnboarding";
import { productionOrderKpisQueryKey } from "@/src/features/production-orders/hooks/useProductionOrderKpis";
import { invalidatePedidoProgress } from "@/src/features/orders/hooks/invalidatePedidoProgress";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import { PRE_ORDERS_KEY } from "@/src/features/pre-orders/constants/preOrdersQueryKeys";
import { productionOrderStatusKey } from "@/src/features/production-order-status/hooks/useProductionOrderStatus";
import { productionOrderCriticalPathKey } from "./useProductionOrderCriticalPath";
import {
  handleCriticalPathWriteError,
  isCriticalPathConflictError,
  type SetCriticalPathFieldError,
} from "./criticalPathErrorMessages";

/** El diálogo lo usa (`useIsMutating`) para no cerrarse a media petición. */
export const updateCriticalPathMutationKey = ["production-order-critical-path-update"] as const;

export interface UpdateCriticalPathVariables {
  opId: number;
  body: CriticalPathUpdateBody;
}

/** Opciones de la mutación, aparte del hook para probarlas sin React. */
export const updateCriticalPathMutationOptions = (
  queryClient: QueryClient,
  setFieldError?: SetCriticalPathFieldError
) => ({
  mutationKey: updateCriticalPathMutationKey,
  mutationFn: ({ opId, body }: UpdateCriticalPathVariables) =>
    updateProductionOrderCriticalPath(opId, body),
  onSuccess: (data: ProductionOrderCriticalPath, { opId }: UpdateCriticalPathVariables) => {
    queryClient.setQueryData(productionOrderCriticalPathKey(opId), data);
    // Los requisitos para pasar a "En producción" salen de esta captura: sin
    // esto, el menú de estatus seguiría marcando "Requisitos pendientes".
    void queryClient.invalidateQueries({ queryKey: productionOrderStatusKey(opId) });
    void queryClient.invalidateQueries({ queryKey: ["production-orders"] });
    void queryClient.invalidateQueries({ queryKey: productionOrderOnboardingKey(opId) });
    void queryClient.invalidateQueries({ queryKey: productionOrderKpisQueryKey });
    void invalidatePedidoProgress(queryClient);
    void queryClient.invalidateQueries({ queryKey: PRE_ORDERS_KEY });
    void queryClient.invalidateQueries({ queryKey: ["special-orders"] });
    toast.success("Ruta crítica actualizada");
  },
  onError: (error: unknown, { opId }: UpdateCriticalPathVariables) => {
    console.error(error);
    if (isCriticalPathConflictError(error) || isNotFoundError(error)) {
      void queryClient.invalidateQueries({ queryKey: ["production-orders"] });
      void queryClient.invalidateQueries({ queryKey: productionOrderOnboardingKey(opId) });
    }
    toast.error(
      handleCriticalPathWriteError(error, "No se pudo guardar la ruta crítica.", setFieldError)
    );
  },
});

/**
 * PATCH de la ruta crítica. No optimista: la respuesta trae los sellos que
 * solo calcula el servidor (los de las casillas de existencia y
 * `fecha_kit_completo`). Como GET y PATCH
 * comparten forma, la respuesta se escribe directo en la caché en vez de
 * volver a pedirla.
 *
 * Desde EC-1130 guardar también cambia la OP: la columna «Ruta crítica» del
 * listado sale de esta captura, y capturar una etapa en una OP Pendiente la
 * pasa a Preparación. La respuesta no trae `estatus_op`, así que no se escribe
 * en caché: se invalidan el listado (`["production-orders"]`, que incluye
 * pestañas, resúmenes y tablero), el detalle de la OP, los indicadores (cuentan
 * por estatus), el avance de los pedidos (kit, trazo y corte son hitos de su
 * trazabilidad), y las pre-órdenes y los pedidos especiales, que muestran el
 * estatus de su OP.
 *
 * Un 409 significa que la OP ya está Completada o Cancelada y que el estatus
 * con que se abrió el diálogo era viejo; un 404, que la OP se dio de baja con el
 * diálogo abierto. En los dos se invalidan el listado y el detalle de la OP
 * (llaves de `useProductionOrders` / `useProductionOrderOnboarding`) para que
 * dejen de mostrarla como estaba.
 */
export const useUpdateProductionOrderCriticalPath = (setFieldError?: SetCriticalPathFieldError) => {
  const queryClient = useQueryClient();
  return useMutation(updateCriticalPathMutationOptions(queryClient, setFieldError));
};
