import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { usePendingCreate, type PendingCreate } from "@/src/hooks/usePendingCreate";
import { isCreateOutcomeUnknown } from "@/src/utils/actionOutcome";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { firstDrfFieldMessage } from "@/src/utils/firstDrfFieldMessage";
import {
  pendingCreateCancelledMessage,
  pendingCreateUnconfirmedMessage,
} from "@/src/utils/pendingCreateOutcome";
import { createOcFromNeeds, getNeedGroups, type CreateOcFromNeedsResponse } from "../services/actions";
import { PRE_ORDERS_KEY } from "@/src/features/pre-orders/constants/preOrdersQueryKeys";
import { isPurchaseOrderCancelled } from "@/src/features/purchase-orders/constants/purchaseOrderStatus";

/**
 * Necesidades agrupadas por material. Llave `["purchase-needs", "grouped"]`.
 * Cambian desde otras sesiones (almacén confirma, se reciben OC), así que se
 * refrescan al montar y al enfocar.
 */
export const usePurchaseNeedGroups = () => {
  const { data, hasLoaded, isLoading, isFetching, isInitialError, refetch } = useGuardedQuery(
    {
      queryKey: ["purchase-needs", "grouped"],
      queryFn: getNeedGroups,
      staleTime: 0,
      refetchOnWindowFocus: true,
    },
    { toastId: "purchase-needs-refetch-error" },
  );
  return { groups: data ?? [], hasLoaded, isLoading, isFetching, isInitialError, refetch };
};

/**
 * Llave fija: un solo envío a la vez. La vista la consulta de forma síncrona
 * (`useMutationLock`) antes de enviar (EC-1087); el reenvío de
 * `useOcFromNeedsPendingCreate` comparte la llave, así que el candado también
 * lo cubre.
 */
export const CREATE_OC_FROM_NEEDS_MUTATION_KEY = ["create-oc-from-needs"] as const;

const FALLBACK = "No se pudo crear la orden de compra.";

/** Lo que mueve la OC consolidada: necesidades, órdenes y pre-órdenes. */
const refreshAfterCreate = (queryClient: QueryClient) =>
  Promise.all(
    [["purchase-needs"], ["purchase-orders"], PRE_ORDERS_KEY].map((queryKey) =>
      queryClient.invalidateQueries({ queryKey }),
    ),
  );

/**
 * Lo que sigue al `201`, del alta o de su reenvío (que trae la OC en su estado
 * ACTUAL: si ya se canceló, lo dice).
 */
const announceCreated = (queryClient: QueryClient, { orden_compra }: CreateOcFromNeedsResponse) => {
  void refreshAfterCreate(queryClient);
  if (isPurchaseOrderCancelled(orden_compra.estatus)) {
    toast(pendingCreateCancelledMessage("orden de compra"), { icon: "ℹ️" });
    return;
  }
  toast.success(
    orden_compra.folio
      ? `Orden de compra ${orden_compra.folio} creada en borrador.`
      : "Orden de compra creada en borrador.",
  );
};

/** Texto del error del alta: el del backend tal cual, o el corte en español. */
export const ocFromNeedsErrorMessage = (error: unknown): string =>
  isCreateOutcomeUnknown(error)
    ? pendingCreateUnconfirmedMessage(error, "orden de compra")
    : (firstDrfFieldMessage(error) ?? extractErrorMessage(error, FALLBACK));

/** Crea UNA OC consolidada (primer envío; ver `useOcFromNeedsPendingCreate`). */
export const useCreateOcFromNeeds = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: CREATE_OC_FROM_NEEDS_MUTATION_KEY,
    mutationFn: createOcFromNeeds,
    onSuccess: (res) => announceCreated(queryClient, res),
    onError: (error) => {
      // Sin respuesta, la OC pudo crearse: se releen las necesidades.
      if (isCreateOutcomeUnknown(error)) void refreshAfterCreate(queryClient);
      toast.error(ocFromNeedsErrorMessage(error));
    },
  });
};

/**
 * La OC desde necesidades PENDIENTE (EC-1098, `usePendingCreate`): con la
 * respuesta perdida no se consolida otra hasta "Reintentar envío", que reenvía
 * el mismo cuerpo con la misma clave y responde la OC ya creada. `onOpen` lleva
 * a la OC registrada, como el alta normal.
 */
export const useOcFromNeedsPendingCreate = ({ onOpen }: { onOpen: (ocId: number) => void }) => {
  const queryClient = useQueryClient();
  return usePendingCreate<CreateOcFromNeedsResponse, null>({
    mutationKey: CREATE_OC_FROM_NEEDS_MUTATION_KEY,
    documento: "orden de compra",
    send: createOcFromNeeds,
    refresh: () => void refreshAfterCreate(queryClient),
    onCreated: (res) => {
      announceCreated(queryClient, res);
      onOpen(res.orden_compra.id);
    },
    onFailed: (error) => toast.error(ocFromNeedsErrorMessage(error)),
  });
};

export type OcFromNeedsPendingCreate = PendingCreate<CreateOcFromNeedsResponse, null>;
