import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { invalidatePreOrderSync } from "@/src/features/pre-orders/hooks/invalidatePreOrderSync";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import type {
  ConsumoPorTalla,
  ConsumoPorTallaPatchPayload,
} from "../interfaces/special-order.interface";
import { getConsumoPorTalla, patchConsumoPorTalla } from "../services/actions";
import {
  type ParsedConsumoPorTallaError,
  parseConsumoPorTallaError,
} from "../utils/consumoPorTallaEdit";
import { SPECIAL_ORDERS_FRESHNESS } from "./useSpecialOrders";

export const consumoPorTallaQueryKey = (pedidoId: number, lineId: number | null) =>
  ["special-order-consumo-por-talla", pedidoId, lineId] as const;

/**
 * Matriz material × talla de una línea con SKU (nucleo-erp#1894). Apagada sin
 * línea. Misma frescura que el detalle: una OP que nace en otra sesión bloquea
 * tallas, y al volver a la pestaña se ve.
 */
export const useConsumoPorTalla = (pedidoId: number, lineId: number | null) => {
  const { data, isLoading, isInitialError, error, refetch } = useGuardedQuery<ConsumoPorTalla>(
    {
      queryKey: consumoPorTallaQueryKey(pedidoId, lineId),
      queryFn: () => getConsumoPorTalla(pedidoId, lineId as number),
      enabled: lineId !== null,
      ...SPECIAL_ORDERS_FRESHNESS,
    },
    { toastId: "special-order-consumo-por-talla-refetch-error" },
  );
  return { data, isLoading, isInitialError, error, refetch };
};

/** Una sola corrección a la vez por línea: el botón se bloquea con esta llave. */
export const consumoPorTallaMutationKey = (pedidoId: number, lineId: number | null) =>
  ["special-order-consumo-por-talla-patch", pedidoId, lineId] as const;

/**
 * Guarda la corrección. Escribe la matriz que responde el backend en su
 * consulta (ya corregida) e invalida lo que recalculó: la pre-orden del pedido,
 * su disponibilidad y las necesidades de compra (`invalidatePreOrderSync`), y el
 * BOM de cada talla. `onServerError` recibe el error
 * normalizado, con cada mensaje en su material.
 */
export const useUpdateConsumoPorTalla = (
  pedidoId: number,
  lineId: number | null,
  onServerError?: (parsed: ParsedConsumoPorTallaError) => void,
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: consumoPorTallaMutationKey(pedidoId, lineId),
    mutationFn: (payload: ConsumoPorTallaPatchPayload) => patchConsumoPorTalla(pedidoId, payload),
    onSuccess: (matriz) => {
      queryClient.setQueryData(consumoPorTallaQueryKey(pedidoId, lineId), matriz);
      void invalidatePreOrderSync(queryClient);
      queryClient.invalidateQueries({ queryKey: ["bom"] });
      toast.success("Consumo por talla guardado. La pre-orden se recalculó.");
    },
    onError: (error, payload) => {
      const parsed = parseConsumoPorTallaError(
        error,
        payload.materia_prima_detalle.map((material) => material.componente),
      );
      onServerError?.(parsed);
      toast.error(parsed.toastMessage);
    },
  });
};
