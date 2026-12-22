import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { usePendingCreate, type CreateSubmission, type PendingCreate } from "@/src/hooks/usePendingCreate";
import { isCreateOutcomeUnknown } from "@/src/utils/actionOutcome";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { firstDrfFieldMessage } from "@/src/utils/firstDrfFieldMessage";
import {
  pendingCreateCancelledMessage,
  pendingCreateUnconfirmedMessage,
} from "@/src/utils/pendingCreateOutcome";
import {
  createdPurchaseOrders,
  createOcFromNeeds,
  getNeedGroups,
  type CreateOcFromNeedsPayload,
  type CreateOcFromNeedsResponse,
} from "../services/actions";
import type { PurchaseNeedGroup } from "../utils/normalizeNeedGroup";
import { allNeedsStillOrdered, markNeedsOrdered } from "../utils/orderedNeeds";
import { severalOrdersCreatedTitle } from "../utils/createdOrders";
import { PRE_ORDERS_KEY } from "@/src/features/pre-orders/constants/preOrdersQueryKeys";
import { isPurchaseOrderCancelled } from "@/src/features/purchase-orders/constants/purchaseOrderStatus";
import type { PurchaseOrder } from "@/src/features/purchase-orders/interfaces/purchase-order.interface";

const NEED_GROUPS_KEY = ["purchase-needs", "grouped"] as const;

/**
 * Necesidades agrupadas por material. Llave `["purchase-needs", "grouped"]`.
 * Cambian desde otras sesiones (almacén confirma, se reciben OC), así que se
 * refrescan al montar y al enfocar.
 */
export const usePurchaseNeedGroups = () => {
  const { data, hasLoaded, isLoading, isFetching, isInitialError, refetch } = useGuardedQuery(
    {
      queryKey: NEED_GROUPS_KEY,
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

/** Lo que mueve el alta desde necesidades: necesidades, órdenes y pre-órdenes. */
const refreshAfterCreate = (queryClient: QueryClient) =>
  Promise.all(
    [["purchase-needs"], ["purchase-orders"], PRE_ORDERS_KEY].map((queryKey) =>
      queryClient.invalidateQueries({ queryKey }),
    ),
  );

/**
 * El `POST` del alta y de su reenvío. Con un lote mixto la vista NO navega, así
 * que marca "En OC" lo que se acaba de pedir ANTES de que se invalide (EC-1163):
 * si la relectura tarda o falla, no se puede volver a elegir. Cancela también la
 * lectura que estuviera en vuelo, anterior al alta, que lo regresaría a
 * pendiente. Best-effort: el alta ya se registró, nada de aquí la hace fallar.
 */
const sendOcFromNeeds = async (queryClient: QueryClient, submission: CreateSubmission) => {
  const response = await createOcFromNeeds(submission);
  try {
    if (allNeedsStillOrdered(createdPurchaseOrders(response))) {
      const { necesidades } = JSON.parse(submission.body) as CreateOcFromNeedsPayload;
      await queryClient.cancelQueries({ queryKey: NEED_GROUPS_KEY });
      queryClient.setQueryData<PurchaseNeedGroup[]>(
        NEED_GROUPS_KEY,
        (groups) => groups && markNeedsOrdered(groups, necesidades),
      );
    }
  } catch (error) {
    console.error("No se pudieron marcar las necesidades ya pedidas", error);
  }
  return response;
};

/**
 * Lo que sigue al `201`, del alta o de su reenvío (que trae cada OC en su estado
 * ACTUAL: si ya se canceló, lo dice). Con varias, el toast solo dice cuántas: el
 * estatus de cada una lo muestra `CreatedOrdersNotice`.
 */
const announceCreated = (queryClient: QueryClient, response: CreateOcFromNeedsResponse) => {
  void refreshAfterCreate(queryClient);
  const orders = createdPurchaseOrders(response);
  if (orders.length > 1) {
    toast.success(severalOrdersCreatedTitle(orders.length));
    return;
  }
  const [orden_compra] = orders;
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

/** Crea la OC consolidada, o dos en un lote mixto (primer envío; ver `useOcFromNeedsPendingCreate`). */
export const useCreateOcFromNeeds = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: CREATE_OC_FROM_NEEDS_MUTATION_KEY,
    mutationFn: (submission: CreateSubmission) => sendOcFromNeeds(queryClient, submission),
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
 * el mismo cuerpo con la misma clave y responde lo ya creado. `onCreated` recibe
 * las OC registradas, como el alta normal.
 */
export const useOcFromNeedsPendingCreate = ({
  onCreated,
}: {
  onCreated: (orders: PurchaseOrder[]) => void;
}) => {
  const queryClient = useQueryClient();
  return usePendingCreate<CreateOcFromNeedsResponse, null>({
    mutationKey: CREATE_OC_FROM_NEEDS_MUTATION_KEY,
    documento: "orden de compra",
    send: (submission) => sendOcFromNeeds(queryClient, submission),
    refresh: () => void refreshAfterCreate(queryClient),
    onCreated: (res) => {
      announceCreated(queryClient, res);
      onCreated(createdPurchaseOrders(res));
    },
    onFailed: (error) => toast.error(ocFromNeedsErrorMessage(error)),
  });
};

export type OcFromNeedsPendingCreate = PendingCreate<CreateOcFromNeedsResponse, null>;
