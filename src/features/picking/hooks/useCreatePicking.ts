import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { invalidateStockQueries } from "@/src/features/stock/utils/invalidateStockQueries";
import { usePendingCreate, type CreateSubmission, type PendingCreate } from "@/src/hooks/usePendingCreate";
import { pendingCreateCancelledMessage } from "@/src/utils/pendingCreateOutcome";
import { createPicking } from "../services/actions";
import type { Picking } from "../interfaces/picking.interface";
import { invalidateIfPedidoRejected, invalidateScheduledPedidos } from "./usePickingOnboarding";
import { parsePickingError, type ParsedPickingError } from "../utils/parsePickingError";
import { invalidatePedidoProgress } from "@/src/features/orders/hooks/invalidatePedidoProgress";

/** Llave del alta (y de su reenvío): con ella en vuelo no se manda otro surtido. */
export const createPickingMutationKey = ["create-picking"] as const;

/**
 * Lo que un surtido mueve, releído al registrarse y también cuando no se sabe
 * si se registró (respuesta perdida, reenvío): la lista del módulo, el "faltan
 * N" de cada pedido (Paso 1, Pedidos de Almacén), el avance del pedido, y la
 * transferencia COMPLETADA que crea el alta (`picking_service.py`): los
 * traspasos, igual que `useCreateStockTransfer`, y toda vista de existencias.
 */
const refreshPickingEffects = (queryClient: QueryClient) => {
  void queryClient.invalidateQueries({ queryKey: ["pickings"] });
  void invalidateScheduledPedidos(queryClient);
  void invalidatePedidoProgress(queryClient);
  void queryClient.invalidateQueries({ queryKey: ["transferencias"] });
  void invalidateStockQueries(queryClient);
};

/**
 * Lo que sigue a un `201`, del alta o de su reenvío. El reenvío trae el surtido
 * en su estado ACTUAL (nucleo-erp#1814): si ya se canceló, lo dice en vez de
 * darlo por registrado. No se lee `ordenes_trabajo_generadas`: el reenvío lo
 * trae vacío y las OT ya no nacen del surtido.
 */
const announcePickingCreated = (queryClient: QueryClient, picking: Picking) => {
  refreshPickingEffects(queryClient);
  if (picking.estado === "Cancelado") toast(pendingCreateCancelledMessage("surtido"), { icon: "ℹ️" });
  else toast.success("Surtido registrado correctamente");
};

/** Texto del error de un alta, como lo muestra el toast. */
const pickingErrorText = (parsed: ParsedPickingError) =>
  parsed.messages.length > 0 ? parsed.messages.join("\n") : parsed.formError ?? "Error al registrar el surtido";

/** Avisa el error de un alta o de un reenvío que falló sin registrar nada. */
const announcePickingError = (queryClient: QueryClient, error: unknown, parsed: ParsedPickingError) => {
  invalidateIfPedidoRejected(queryClient, error);
  if (parsed.unconfirmed) refreshPickingEffects(queryClient);
  // Dato desactualizado: no es un fallo del usuario, solo cambiaron los
  // pendientes. Toast NEUTRO; el Paso 2 recarga el onboarding.
  if (parsed.staleData) {
    toast("Las cantidades disponibles cambiaron. Revisa el surtido antes de volver a registrar.", {
      icon: "🔄",
    });
    return;
  }
  toast.error(pickingErrorText(parsed));
};

/**
 * Mutación para crear un picking parcial con su envío (clave y cuerpo ya
 * serializado, de `usePickingPendingCreate`). `onServerError` recibe el error
 * ya normalizado para que el Paso 2 lo reparta entre el banner, los campos y
 * —si `staleData`— dispare la recarga del onboarding.
 */
export const useCreatePicking = (onServerError?: (parsed: ParsedPickingError) => void) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: createPickingMutationKey,
    mutationFn: (submission: CreateSubmission) => createPicking(submission),
    onSuccess: (picking) => announcePickingCreated(queryClient, picking),
    onError: (error) => {
      const parsed = parsePickingError(error);
      onServerError?.(parsed);
      announcePickingError(queryClient, error, parsed);
    },
  });
};

/**
 * El alta de surtido PENDIENTE (EC-1082, `usePendingCreate`): vive en
 * `PickingForm`, fuera del diálogo, así que cerrar y volver a abrir no la
 * borra. "Reintentar envío" reenvía el mismo cuerpo con la misma clave; si el
 * surtido quedó registrado, `onDone` cierra el diálogo.
 */
export const usePickingPendingCreate = ({ onDone }: { onDone?: () => void } = {}) => {
  const queryClient = useQueryClient();
  return usePendingCreate<Picking, null>({
    mutationKey: createPickingMutationKey,
    documento: "surtido",
    send: createPicking,
    refresh: () => refreshPickingEffects(queryClient),
    onCreated: (picking) => announcePickingCreated(queryClient, picking),
    onFailed: (error) => announcePickingError(queryClient, error, parsePickingError(error)),
    onDone,
  });
};

export type PickingPendingCreate = PendingCreate<Picking, null>;
