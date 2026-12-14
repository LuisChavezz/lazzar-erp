import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { usePendingCreate, type CreateSubmission, type PendingCreate } from "@/src/hooks/usePendingCreate";
import { isCreateOutcomeUnknown } from "@/src/utils/actionOutcome";
import {
  pendingCreateCancelledMessage,
  pendingCreateUnconfirmedMessage,
} from "@/src/utils/pendingCreateOutcome";
import { postPurchaseOrder } from "../services/actions";
import { purchaseOrderReceiptKpisQueryKey } from "@/src/features/purchase-order-receipts/hooks/usePurchaseOrderReceiptKpis";
import type { PurchaseOrderOnboardingResponse } from "../interfaces/purchase-order-onboarding.interface";
import { isPurchaseOrderCancelled } from "../constants/purchaseOrderStatus";
import {
  readPurchaseOrderHeaderErrors,
  type PurchaseOrderHeaderFieldErrors,
} from "../utils/purchaseOrderHeaderErrors";
import {
  purchaseOrderLineErrors,
  purchaseOrderLineErrorsToast,
  type PurchaseOrderLineError,
  type SentPurchaseOrderLine,
} from "../utils/purchaseOrderCreate";

/** Qué hacer con un `400` del alta (del primer envío o de su reenvío). */
export interface PurchaseOrderCreateErrorHandlers {
  /**
   * El backend rechazó campos del encabezado (`referencia`, `tipo_compra`,
   * `pedidos`…): el llamador los muestra bajo su campo en el Step 1.
   */
  onHeaderFieldErrors?: (errors: PurchaseOrderHeaderFieldErrors) => void;
  /** Errores de renglón ya ubicados en lo enviado (vacío si no hubo). */
  onLineErrors?: (errors: PurchaseOrderLineError[]) => void;
}

/**
 * Llave fija del alta: el paso 2 la consulta de forma síncrona
 * (`useMutationLock`) antes de cada POST, así un doble clic no crea dos OC
 * (EC-1087). El reenvío de `usePurchaseOrderPendingCreate` comparte la llave,
 * así que el candado también lo cubre.
 */
export const POST_PURCHASE_ORDER_MUTATION_KEY = ["post-purchase-order"] as const;

const FALLBACK = "Error al registrar la orden de compra";

/**
 * Lo que mueve un alta de OC. Al perderse una respuesta y tras cada respuesta
 * del reenvío también, porque la OC pudo haberse registrado.
 */
const refreshAfterCreate = (queryClient: QueryClient) => {
  void queryClient.invalidateQueries({ queryKey: ["purchase-orders"] });
  void queryClient.invalidateQueries({ queryKey: ["purchase-order-onboarding"] });
  // Indicadores de Recepciones: cuentan OCs y sus cantidades ordenadas.
  void queryClient.invalidateQueries({ queryKey: purchaseOrderReceiptKpisQueryKey });
};

/**
 * Lo que sigue a la respuesta del alta o de su reenvío. El reenvío trae la OC en
 * su estado ACTUAL (`200`, como el alta): si ya se canceló, lo dice.
 */
const announceCreated = (queryClient: QueryClient, response: PurchaseOrderOnboardingResponse) => {
  refreshAfterCreate(queryClient);
  const orden = response?.orden_compra;
  if (orden && isPurchaseOrderCancelled(orden.estatus)) {
    toast(pendingCreateCancelledMessage("orden de compra"), { icon: "ℹ️" });
    return;
  }
  toast.success(orden?.folio ? `Orden de compra ${orden.folio} registrada` : "Orden de compra registrada");
};

/**
 * Reparte el `400` de un alta de OC sin avisar: encabezado al Step 1 y
 * renglones a la lista del Step 2. Devuelve el texto del toast. Sola, la usa el
 * reenvío con el formulario montado, cuyo toast ya sale del `onFailed` de
 * `usePurchaseOrderPendingCreate`.
 */
export const distributePurchaseOrderCreateError = (
  error: unknown,
  lines: readonly SentPurchaseOrderLine[],
  { onHeaderFieldErrors, onLineErrors }: PurchaseOrderCreateErrorHandlers,
): { toastMessage: string } => {
  const lineErrors = purchaseOrderLineErrors(error, lines);
  onLineErrors?.(lineErrors);
  const { fieldErrors, toastMessage } = readPurchaseOrderHeaderErrors(error, FALLBACK);
  const hasHeaderErrors = Object.keys(fieldErrors).length > 0;
  if (hasHeaderErrors) onHeaderFieldErrors?.(fieldErrors);
  return {
    toastMessage: hasHeaderErrors ? toastMessage : (purchaseOrderLineErrorsToast(lineErrors) ?? toastMessage),
  };
};

/**
 * Reparte el error de un alta de OC (`distributePurchaseOrderCreateError`) y
 * avisa. Sin respuesta legible, el texto en español del corte
 * (la OC pudo registrarse: «Reintentar envío» no la duplica).
 */
export const reportPurchaseOrderCreateError = (
  error: unknown,
  lines: readonly SentPurchaseOrderLine[],
  { onHeaderFieldErrors, onLineErrors }: PurchaseOrderCreateErrorHandlers,
) => {
  if (isCreateOutcomeUnknown(error)) {
    toast.error(pendingCreateUnconfirmedMessage(error, "orden de compra"));
    return;
  }
  const { toastMessage } = distributePurchaseOrderCreateError(error, lines, { onHeaderFieldErrors, onLineErrors });
  toast.error(toastMessage);
};

/** Lo que recibe la mutación: el envío (clave y cuerpo exactos) y los renglones enviados. */
export interface CreatePurchaseOrderVariables {
  submission: CreateSubmission;
  lines: readonly SentPurchaseOrderLine[];
}

/** Primer envío del alta de OC (encabezado y renglones en un solo POST). */
export const usePostPurchaseOrder = (handlers: PurchaseOrderCreateErrorHandlers = {}) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: POST_PURCHASE_ORDER_MUTATION_KEY,
    mutationFn: ({ submission }: CreatePurchaseOrderVariables) => postPurchaseOrder(submission),
    onSuccess: (response) => announceCreated(queryClient, response),
    onError: (error, { lines }) => {
      if (isCreateOutcomeUnknown(error)) refreshAfterCreate(queryClient);
      reportPurchaseOrderCreateError(error, lines, handlers);
    },
  });
};

/**
 * Lo que guarda el envío pendiente: los renglones enviados (para nombrar sus
 * errores) y el asistente que lo mandó (`formId`, uno por montaje), para no
 * repartir su rechazo en el de otra captura (el diálogo se pudo cerrar y
 * reabrir).
 */
export interface PurchaseOrderPendingMeta {
  formId: string;
  lines: readonly SentPurchaseOrderLine[];
}

/**
 * Reparte el rechazo de "Reintentar envío" (como `distributePurchaseOrderCreateError`)
 * solo si el envío salió de la captura `formId`; si no, queda el toast del
 * `onFailed` de `usePurchaseOrderPendingCreate`.
 */
export const distributePurchaseOrderRetryFailure = (
  formId: string,
  error: unknown,
  meta: PurchaseOrderPendingMeta,
  handlers: PurchaseOrderCreateErrorHandlers,
) => {
  if (meta.formId !== formId) return;
  void distributePurchaseOrderCreateError(error, meta.lines, handlers);
};

/**
 * El alta de OC PENDIENTE (EC-1098, `usePendingCreate`): vive en
 * `PurchaseOrderView`, fuera del diálogo, así que cerrarlo y volver a abrirlo no
 * la borra. "Reintentar envío" reenvía el mismo cuerpo con la misma clave; si la
 * OC quedó registrada, `onDone` cierra el diálogo.
 */
export const usePurchaseOrderPendingCreate = ({ onDone }: { onDone?: () => void } = {}) => {
  const queryClient = useQueryClient();
  return usePendingCreate<PurchaseOrderOnboardingResponse, PurchaseOrderPendingMeta>({
    mutationKey: POST_PURCHASE_ORDER_MUTATION_KEY,
    documento: "orden de compra",
    send: postPurchaseOrder,
    refresh: () => refreshAfterCreate(queryClient),
    onCreated: (response) => announceCreated(queryClient, response),
    // Sin el formulario a la mano (p. ej. el diálogo se reabrió): solo el toast.
    onFailed: (error, { lines }) => reportPurchaseOrderCreateError(error, lines, {}),
    onDone,
  });
};

export type PurchaseOrderPendingCreate = PendingCreate<PurchaseOrderOnboardingResponse, PurchaseOrderPendingMeta>;
