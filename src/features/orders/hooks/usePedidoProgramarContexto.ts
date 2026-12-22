"use client";

import { useQueryClient } from "@tanstack/react-query";
import { PEDIDO_PROGRAMAR_QUERY_KEY } from "@/src/constants/stockQueryKeys";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { getPedidoProgramarContexto } from "../services/actions";
import { withStaleProgramarRowRefresh } from "../utils/pedidoProgramarErrors";
import type { PedidoProgramarContexto } from "../interfaces/pedido-programacion.interface";

/**
 * Llave de "Programar pedido". Fuera del prefijo `["pedido-detail"]`: su
 * prefijo vive en `stockQueryKeys` para que `invalidateStockQueries` la relea
 * tras cualquier movimiento de inventario. Las mutaciones que cambian el pedido
 * (programar, editar en Mesa de Control, vincular SKU de muestra, avance) la
 * invalidan por su cuenta.
 */
export const pedidoProgramarQueryKey = (pedidoId: number) =>
  [...PEDIDO_PROGRAMAR_QUERY_KEY, pedidoId] as const;

/**
 * Contexto de "Programar pedido" (`GET /ventas/pedidos/{id}/programar/`).
 *
 * El guardado REEMPLAZA la lista entera, así que el diálogo solo monta el
 * formulario con datos leídos en ESTA apertura (EC-1161): `refetchOnMount:
 * "always"` + `gcTime: 0`, y `useOpeningRead` con `dataUpdatedAt` e
 * `isFetchedAfterMount` (que también es `true` tras una lectura fallida, por eso
 * no basta solo). Mismo criterio que `useRolePermissions`. Pasar `signal` hace
 * que TanStack cancele la lectura al desmontar; sin eso, una apertura posterior
 * se uniría a la petición vieja en vez de lanzar la suya.
 *
 * `enabled: false` mientras siga en curso un guardado anterior del pedido.
 * `staleTime: 0`: al habilitarla debe leer aunque haya una copia en caché
 * (`refetchOnMount` solo cuenta al montar).
 *
 * El 404 (pedido dado de baja o de otra empresa) es definitivo. El 400 de
 * permiso tampoco se reintenta (`retryUnlessClientError`) y llega como
 * `isInitialError` + `error`. Un refetch fallido con datos (una invalidación
 * con el diálogo abierto) conserva el formulario y avisa por toast.
 *
 * Un 404 o un 400 de pedido no programable dicen que la fila que ofreció
 * "Programar" estaba desactualizada: el `queryFn` relee los listados de
 * pedidos (`withStaleProgramarRowRefresh`, EC-781).
 */
export const usePedidoProgramarContexto = (
  pedidoId: number,
  { enabled = true }: { enabled?: boolean } = {},
) => {
  const queryClient = useQueryClient();
  const {
    data,
    dataUpdatedAt,
    isFetching,
    isFetchedAfterMount,
    isInitialError,
    isDefinitiveError,
    error,
    refetch,
  } = useGuardedQuery<PedidoProgramarContexto>(
    {
      queryKey: pedidoProgramarQueryKey(pedidoId),
      queryFn: withStaleProgramarRowRefresh(queryClient, (signal) =>
        getPedidoProgramarContexto(pedidoId, signal),
      ),
      enabled: enabled && pedidoId > 0,
      retry: retryUnlessClientError,
      staleTime: 0,
      refetchOnMount: "always",
      gcTime: 0,
    },
    {
      toastId: "pedido-programar-refetch-error",
      errorMessage: "No se pudo actualizar la programación del pedido. Mostrando datos anteriores.",
      isDefinitiveError: isNotFoundError,
    },
  );

  return {
    data,
    dataUpdatedAt,
    isFetching,
    isFetchedAfterMount,
    isInitialError,
    isNotFound: isDefinitiveError,
    error,
    refetch,
  };
};
