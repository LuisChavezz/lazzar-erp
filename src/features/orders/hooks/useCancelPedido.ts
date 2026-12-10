"use client";

import { hashKey, useMutation, useQueryClient } from "@tanstack/react-query";
import type { Query, QueryKey } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { dropQueriesWhenUnobserved } from "@/src/hooks/dropQueriesWhenUnobserved";
import { useMutationLock } from "@/src/hooks/useMutationLock";
import { toastWarning } from "@/src/utils/toastWarning";
import { drfActionErrorMessage, isNotFoundError } from "@/src/utils/drfWriteErrors";
import { drfFieldMessage } from "@/src/utils/firstDrfFieldMessage";
import { invalidateStockQueries } from "@/src/features/stock/utils/invalidateStockQueries";
import { invalidateScheduledPedidos } from "@/src/features/picking/hooks/usePickingOnboarding";
import { cancelPedido } from "../services/actions";
import { DOCUMENT_AUDIT_QUERY_KEY } from "@/src/features/document-audit/hooks/useDocumentAuditList";
import type {
  PedidoCancelOcBloqueante,
  PedidoCancelResponse,
} from "../interfaces/pedido-cancel.interface";
import { PEDIDO_KPIS_QUERY_KEY } from "../constants/pedidoKpis";
import { ORDERS_QUERY_KEY } from "../constants/ordersQueryKeys";
import { pedidoDetailQueryKey } from "./usePedidoDetail";
import { pedidoMesaControlContextoQueryKey } from "./usePedidoMesaControlContexto";
import { pedidoProgramarQueryKey } from "./usePedidoProgramarContexto";
import { pedidoTrazabilidadQueryKey } from "./usePedidoTrazabilidad";
import { pedidoDocumentosQueryKey } from "./usePedidoDocumentos";
import { pedidoCancelSummary } from "../utils/pedidoCancelSummary";
import { pedidoCancelBlockingOcs } from "../utils/pedidoCancelBlockingOcs";
import { PRE_ORDERS_KEY } from "@/src/features/pre-orders/constants/preOrdersQueryKeys";

interface CancelPedidoVariables {
  /** Folio que mostró quien llama, para el toast si la respuesta no lo trae. */
  folio: string | null;
  motivo: string;
  /**
   * Quien llama pinta el error de `motivo` bajo su campo: lo recibe aquí y no
   * sale en toast. Sin él, ese error sale en toast como los demás.
   */
  onMotivoError?: (message: string) => void;
  /**
   * Quien llama pinta las OC que bloquean la cancelación (400
   * `ordenes_compra_bloqueantes`, EC-973): las recibe aquí y el rechazo no sale
   * en toast. Sin él, sale en toast el texto de `ordenes_compra`.
   */
  onBlockingOcs?: (ocs: PedidoCancelOcBloqueante[]) => void;
  /** Cualquier otro fallo (no 404), después de su toast. */
  onError?: (error: unknown) => void;
}

/** Candado de la cancelación, ÚNICO por pedido (ver `useCancelPedido`). */
export const cancelPedidoMutationKey = (pedidoId: number) =>
  ["cancel-pedido", pedidoId] as const;

/**
 * Consultas de UN pedido que, tras cancelarlo, responderían 404: el backend lo
 * da de baja (`activo = false`) y ninguna de sus rutas de detalle lo encuentra.
 */
const pedidoRecordQueryKeys = (pedidoId: number): QueryKey[] => [
  pedidoDetailQueryKey(pedidoId),
  pedidoTrazabilidadQueryKey(pedidoId),
  pedidoDocumentosQueryKey(pedidoId),
  pedidoProgramarQueryKey(pedidoId),
  pedidoMesaControlContextoQueryKey(pedidoId),
];

/**
 * ¿La consulta es de ese pedido? Se arma UNA vez por pedido y la usan tanto la
 * cancelación de sus peticiones en vuelo como su salida de la caché, así que
 * las dos actúan siempre sobre el mismo conjunto.
 */
const isPedidoRecordQuery = (pedidoId: number) => {
  const hashes = new Set(pedidoRecordQueryKeys(pedidoId).map((queryKey) => hashKey(queryKey)));
  return (query: Query) => hashes.has(query.queryHash);
};

const PEDIDO_ALREADY_CANCELLED_MESSAGE =
  "El pedido ya no está disponible; puede que ya se haya cancelado.";

const cancelPedidoErrorMessage = (error: unknown): string =>
  drfActionErrorMessage(
    error,
    "No se pudo cancelar el pedido. Intenta de nuevo.",
    PEDIDO_ALREADY_CANCELLED_MESSAGE,
  );

/**
 * Cancela UN pedido (`POST /ventas/pedidos/{id}/cancelar/`). Sin optimismo: la
 * fila sale del listado solo cuando el backend lo confirma.
 *
 * Candado contra el doble envío: la mutación misma, con `mutationKey` POR
 * PEDIDO (`useMutationLock`), el mismo para el diálogo de Mesa de Control y el
 * del detalle 360°.
 *
 * Al cancelarse, el pedido queda con `activo = false`: deja de listarse y su
 * detalle responde 404. Por eso sus consultas propias (detalle, trazabilidad,
 * programación, contexto de edición) se CANCELAN y se sacan de la caché en vez
 * de invalidarse (`dropQueriesWhenUnobserved`: un observador montado las
 * volvería a pedir). Se invalidan las existencias (`invalidateStockQueries`), los listados
 * (`["orders"]` por prefijo: Mesa de Control, Programados, Mis pedidos y los
 * selectores de otros módulos), los indicadores de "Mis pedidos" y los pedidos
 * especiales. Nada de eso se espera: el toast sale en cuanto el POST responde
 * y el diálogo se cierra sin aguardar a que los listados se relean (la fila
 * sale cuando llega su relectura).
 *
 * Sus peticiones en vuelo se cancelan también ANTES del POST (`onMutate`): una
 * lectura del detalle que respondiera 404 a media cancelación cambiaría la
 * página por "Pedido no encontrado".
 *
 * Un 404 de `cancelar/` significa que el pedido ya no existe para el backend
 * (otra sesión lo canceló): se trata como cancelado para ESTE registro (mismo
 * desalojo e invalidaciones, y el `onSuccess` de la llamada, para salir del
 * detalle), con un aviso en vez del toast de éxito.
 *
 * Errores: el mensaje del backend tal cual (`pedido` con los documentos vivos,
 * `permiso`, `estatus`, `motivo`, `ordenes_compra`), en un toast. El de
 * `motivo` no sale en toast si quien llama lo pinta bajo su campo
 * (`onMotivoError`), ni el de las OC que bloquean si quien llama las lista
 * (`onBlockingOcs`): se decide SOLO en el `onError` de la mutación. Esos 400
 * no cambian nada.
 */
export const useCancelPedido = (pedidoId: number) => {
  const queryClient = useQueryClient();
  const mutationKey = cancelPedidoMutationKey(pedidoId);
  const { isRunning: isCancelling, isIdle } = useMutationLock(mutationKey);
  const isRecordQuery = isPedidoRecordQuery(pedidoId);

  /**
   * El pedido ya no existe: fuera sus consultas y releer lo que lo lista. Solo
   * espera lo local (cancelar y sacar sus consultas); las relecturas corren
   * sin `await`.
   */
  const forgetPedido = async () => {
    await queryClient.cancelQueries({ predicate: isRecordQuery });
    dropQueriesWhenUnobserved(
      queryClient,
      queryClient.getQueryCache().findAll({ predicate: isRecordQuery }),
    );
    // Inventario: un pedido autorizado antes del #704 del backend aún puede
    // devolver existencias al cancelarse. Fuera las consultas de ESTE pedido
    // (su "Programar pedido" ya salió arriba y releerlo daría 404).
    void invalidateStockQueries(queryClient, { exclude: isRecordQuery });
    void queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
    // Un pedido cancelado deja de estar por surtir (Pedidos de Almacén).
    void invalidateScheduledPedidos(queryClient);
    void queryClient.invalidateQueries({ queryKey: PEDIDO_KPIS_QUERY_KEY });
    void queryClient.invalidateQueries({ queryKey: ["special-orders"] });
    // Cascada (nucleo-erp#1357): la pre-orden abierta se cancela (sus
    // necesidades pendientes se cancelan y las ya en OC quedan huérfanas) y las
    // OC autorizadas o parcialmente recibidas quedan con `pedido_cancelado`.
    // Prefijos: listados, detalles, historial del proveedor y los contadores
    // del sidebar (`[..., "summary"]`). La bitácora registra la cancelación.
    void queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
    void queryClient.invalidateQueries({ queryKey: PRE_ORDERS_KEY });
    void queryClient.invalidateQueries({ queryKey: ["purchase-needs"] });
    void queryClient.invalidateQueries({ queryKey: DOCUMENT_AUDIT_QUERY_KEY });
  };

  const mutation = useMutation<PedidoCancelResponse, unknown, CancelPedidoVariables>({
    mutationKey,
    mutationFn: ({ motivo }) => cancelPedido(pedidoId, { motivo }),
    onMutate: () => queryClient.cancelQueries({ predicate: isRecordQuery }),
    // El toast sale en cuanto el POST responde; la limpieza corre en `finally`
    // porque el pedido ya se canceló y su fila tiene que salir pase lo que pase.
    onSuccess: async (response, { folio }) => {
      try {
        toast.success(pedidoCancelSummary(response, { id: pedidoId, folio }));
      } finally {
        await forgetPedido();
      }
    },
    onError: async (error, { onMotivoError, onBlockingOcs, onError }) => {
      if (isNotFoundError(error)) {
        toastWarning(PEDIDO_ALREADY_CANCELLED_MESSAGE);
        await forgetPedido();
        return;
      }
      const motivoMessage = onMotivoError ? drfFieldMessage(error, "motivo") : undefined;
      if (onMotivoError && motivoMessage) {
        onMotivoError(motivoMessage);
        return;
      }
      const blockingOcs = onBlockingOcs ? pedidoCancelBlockingOcs(error) : null;
      if (onBlockingOcs && blockingOcs) {
        onBlockingOcs(blockingOcs);
        return;
      }
      toast.error(cancelPedidoErrorMessage(error));
      onError?.(error);
    },
  });

  /**
   * Dispara la cancelación salvo que ya haya una en vuelo para ESTE pedido
   * (consulta síncrona a la caché). `folio` es el que se mostró, para el
   * toast, y `motivo` va ya validado y recortado. `onSuccess` corre tras
   * cancelar, también si el pedido ya estaba cancelado (404); los errores se
   * reparten en el `onError` de la mutación (`onMotivoError`/`onError`).
   */
  const cancel = (
    folio: string | null,
    motivo: string,
    options: {
      onSuccess?: () => void;
      onError?: (error: unknown) => void;
      onMotivoError?: (message: string) => void;
      onBlockingOcs?: (ocs: PedidoCancelOcBloqueante[]) => void;
    } = {},
  ) => {
    if (!isIdle()) return;
    const { onSuccess, onError, onMotivoError, onBlockingOcs } = options;
    mutation.mutate(
      { folio, motivo, onMotivoError, onBlockingOcs, onError },
      {
        onSuccess,
        onError: (error) => {
          if (isNotFoundError(error)) onSuccess?.();
        },
      },
    );
  };

  return { cancel, isCancelling };
};
