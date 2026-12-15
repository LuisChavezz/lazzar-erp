import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { cancelacionPendienteMessage } from "@/src/utils/cancelacionPendienteMessage";
import { toastWarning } from "@/src/utils/toastWarning";
import { ORDERS_QUERY_KEY } from "@/src/features/orders/constants/ordersQueryKeys";
import { pedidoDetailQueryKey } from "@/src/features/orders/hooks/usePedidoDetail";
import { pedidoTrazabilidadQueryKey } from "@/src/features/orders/hooks/usePedidoTrazabilidad";
import { pedidoDocumentosQueryKey } from "@/src/features/orders/hooks/usePedidoDocumentos";
import { cancelInvoice } from "../services/actions";
import type { Invoice } from "../interfaces/invoice.interface";
import { INVOICE_STATUS } from "../constants/invoiceStatus";
import {
  cancelInvoiceErrorMessage,
  getInvoiceCancelBlockReason,
  isInvoiceCancellable,
  isInvoiceCfdiCancellationRequested,
  isInvoiceCfdiCancelled,
  getInvoiceLockedSatCancelMotive,
} from "../utils/invoiceCancellation";
import {
  isSatCancelMotiveLockedElsewhere,
  type SatCancelMotive,
} from "@/src/constants/satCancelMotives";
import { isInvoiceStamped } from "../utils/invoiceStamping";
import { invoiceOnboardingQueryKey } from "./useInvoiceOnboarding";
import {
  fetchFreshInvoice,
  invalidateInvoiceBaseQueries,
} from "./invoiceActionMutation";
import { PrecheckError, useMutationLock } from "@/src/hooks/useMutationLock";
import { isActionOutcomeUnknown } from "@/src/utils/actionOutcome";
import { invoiceRetrieveFreshOptions } from "./useInvoiceRetrieveFresh";
import { drfFieldMessage } from "@/src/utils/firstDrfFieldMessage";
import { invoiceCancelErrorToastOptions } from "../utils/invoiceCancelBlockedSteps";

/**
 * El `400 {"motivo": ...}` de `cancelar/` (EC-950): el diálogo lo pinta bajo su
 * campo, así que no va en toast. Compartido con `useCancelCancelledInvoiceCfdi`.
 */
export const cancelInvoiceMotivoError = (error: unknown): string | undefined =>
  error instanceof PrecheckError ? undefined : drfFieldMessage(error, "motivo");

/**
 * Lo que una cancelación REAL mueve fuera de la factura: las piezas pendientes
 * del pedido (onboarding), el pedido 360° y su lista, las cuentas por cobrar
 * (listado y detalle), las pólizas (contrapóliza) y los clientes de
 * contabilidad (su saldo: la CxC pasa a cancelada). No hay saldo a favor que
 * refrescar: desde nucleo-erp#1885 el backend no cancela una factura con
 * cobros aplicados. Corre tras el éxito y tras un corte sin
 * respuesta, cuando la cancelación pudo aplicarse (EC-939). Sin `pedidoId`
 * (no se conoce) solo relee los prefijos, que ya alcanzan la lista de pedidos.
 */
const invalidateInvoiceCancelEffects = (
  queryClient: QueryClient,
  pedidoId: Invoice["pedido"] | undefined,
) => {
  if (pedidoId) {
    queryClient.invalidateQueries({ queryKey: invoiceOnboardingQueryKey(pedidoId) });
    queryClient.invalidateQueries({ queryKey: pedidoDetailQueryKey(pedidoId) });
    queryClient.invalidateQueries({ queryKey: pedidoTrazabilidadQueryKey(pedidoId) });
    queryClient.invalidateQueries({ queryKey: pedidoDocumentosQueryKey(pedidoId) });
  }
  // Prefijos: alcanzan también las variantes con filtros y los detalles.
  queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
  queryClient.invalidateQueries({ queryKey: ["accounts-receivable"] });
  queryClient.invalidateQueries({ queryKey: ["accounts-receivable-detail"] });
  queryClient.invalidateQueries({ queryKey: ["polizas"] });
  queryClient.invalidateQueries({ queryKey: ["accounting-customers"] });
};

/** Candado de la cancelación, ÚNICO por factura (ver `useCancelInvoice`). */
export const cancelInvoiceMutationKey = (invoiceId: number) =>
  ["cancel-invoice", invoiceId] as const;

/**
 * Resultado de cancelar. `not-cancellable`: el retrieve previo encontró la
 * factura ya `Cancelada` (u otra que dejó de ser cancelable, p. ej. eliminada
 * o con el timbrado pendiente de confirmación) y NO se hizo el POST.
 * `needs-confirmation`: después de abrir el diálogo la factura se timbró, su
 * cancelación quedó solicitada, o su motivo SAT quedó fijo en otro distinto
 * del elegido, y el diálogo no lo avisaba; NO se hizo el POST y hay que
 * volver a confirmar con la factura fresca.
 * `requested`: el SAT dejó la cancelación pendiente de que el receptor la
 * acepte (`cancelacion_pendiente`). No es un éxito, pero tampoco un fallo: la
 * factura sigue en su `estatus`, el backend guardó
 * `cfdi_cancelacion_solicitada` y `message` es su texto tal cual. No lleva la
 * factura: la única a mano es la del precheck, anterior a ese cambio.
 */
export type CancelInvoiceResult =
  | { outcome: "cancelled"; invoice: Invoice }
  | { outcome: "not-cancellable"; invoice: Invoice }
  | { outcome: "needs-confirmation"; invoice: Invoice }
  | { outcome: "requested"; message: string };

/** Lo que manda el diálogo: el motivo, el motivo SAT y qué decía su aviso del CFDI. */
interface CancelInvoiceVariables {
  /** Motivo de la cancelación, obligatorio (nucleo-erp#1356, EC-950). */
  motivo: string;
  /**
   * Motivo SAT elegido (o el fijo), obligatorio cuando el diálogo mostraba un
   * CFDI vigente (`willInvoiceCancelReachSat`); `null` cuando no iba al SAT.
   * Requerido a propósito: omitirlo no compila.
   */
  motivoSat: SatCancelMotive | null;
  /** ¿El diálogo mostraba la factura timbrada (con el aviso del SAT)? */
  shownStamped: boolean;
  /** ¿El diálogo mostraba la cancelación ya solicitada (con su aviso)? */
  shownRequested: boolean;
}

/**
 * ¿Hay que detener la cancelación para volver a confirmar? Solo si el retrieve
 * fresco trae un CFDI vigente (`cfdi_uuid` sin `cfdi_cancelado`) que el
 * diálogo no mostraba: `cancelar/` lo cancelaría ante el SAT sin que el
 * usuario lo viera advertido. El caso inverso (el diálogo avisó del SAT y el
 * CFDI ya está cancelado) no se detiene: el backend se salta el SAT.
 */
const stampedSinceShown = (current: Invoice, shownStamped: boolean): boolean =>
  !shownStamped && isInvoiceStamped(current) && !isInvoiceCfdiCancelled(current);

/**
 * Lo mismo para la cancelación solicitada: si el retrieve fresco la trae y el
 * diálogo no la mostraba, el usuario no vio que confirmar vuelve a consultar
 * al SAT (`INVOICE_CANCEL_ALREADY_REQUESTED_MESSAGE`).
 */
const requestedSinceShown = (current: Invoice, shownRequested: boolean): boolean =>
  !shownRequested && isInvoiceCfdiCancellationRequested(current);

/**
 * Mensaje de un fallo de una cancelación: el del precheck tal cual, o el del
 * backend. Compartido con `useCancelCancelledInvoiceCfdi` (mismo endpoint).
 */
export const cancelInvoiceMutationErrorMessage = (
  error: unknown,
  unconfirmedMessage?: string,
): string =>
  error instanceof PrecheckError ? error.message : cancelInvoiceErrorMessage(error, unconfirmedMessage);

/**
 * `POST cancelar/` con la cancelación solicitada separada: un `400` con la
 * llave `cancelacion_pendiente` (`cancelacionPendienteMessage`) es el
 * resultado `requested`, no un error; cualquier otro fallo se propaga.
 * Compartido con `useCancelCancelledInvoiceCfdi` (mismo endpoint).
 */
export const postInvoiceCancel = async (
  args: Parameters<typeof cancelInvoice>[0],
): Promise<
  | { outcome: "posted"; invoice: Awaited<ReturnType<typeof cancelInvoice>> }
  | { outcome: "requested"; message: string }
> => {
  try {
    return { outcome: "posted", invoice: await cancelInvoice(args) };
  } catch (error) {
    const message = cancelacionPendienteMessage(error);
    if (message) return { outcome: "requested", message };
    throw error;
  }
};

const errorMessageOf = cancelInvoiceMutationErrorMessage;

/**
 * Cancela UNA factura (`POST /finanzas/facturas/{id}/cancelar/`).
 *
 * Candado contra el doble envío: la mutación misma, con `mutationKey` POR
 * FACTURA (`cancelInvoiceMutationKey`), igual que `useCreateAndOpenQuote`
 * (`useMutationLock`): el mismo para el diálogo del listado y el del
 * detalle.
 *
 * Antes del POST pide el retrieve FRESCO: cancelar una ya cancelada responde
 * `200` sin efecto y sin guardar el motivo, y la respuesta no distingue ese
 * caso de una cancelación real. Si la factura ya no es cancelable no se hace
 * el POST y se avisa. Tampoco si trae `cfdi_pendiente` (pudo quedar así después
 * de cargar la vista; ver `getInvoiceCancelBlockReason`). Una factura timbrada
 * SÍ se cancela: `cancelar/` cancela antes su CFDI ante el SAT. Si se timbró
 * DESPUÉS de abrir el diálogo (que entonces no avisaba del SAT), tampoco hay
 * POST: el resultado `needs-confirmation` le pasa al diálogo la factura fresca
 * para que muestre el aviso y pida confirmar de nuevo (`stampedSinceShown`).
 * Igual si su cancelación quedó solicitada después de abrirlo
 * (`requestedSinceShown`), o si su motivo SAT quedó fijo en otro distinto del
 * elegido (`isSatCancelMotiveLockedElsewhere`: el listado no trae la reserva
 * de un intento sin respuesta y el backend respondería 400).
 * Esa comparación vive aquí y no en `fetchFreshInvoice`, que es compartido con
 * el timbrado y solo trae y cachea el retrieve: qué vio el usuario es una
 * regla de la cancelación.
 *
 * Al TERMINAR, con cualquier resultado, refresca el listado, el retrieve y el
 * desglose de esa factura. Tras una cancelación real refresca además lo que
 * depende de ella: las piezas pendientes del pedido (onboarding), el pedido
 * 360° y su lista, las cuentas por cobrar (listado y detalle: su CxC pasa a
 * cancelada), las pólizas (contrapóliza de una Emitida) y los clientes de
 * contabilidad (su saldo). Lo cobrado no se convierte en saldo a favor: con
 * cobros aplicados, REP o notas vigentes el backend rechaza la cancelación
 * (nucleo-erp#1885, ver Errores).
 *
 * Cancelación solicitada: un `400` con la llave `cancelacion_pendiente`
 * (`cancelacionPendienteMessage`, por la LLAVE, nunca por el texto) es el
 * resultado `requested`, no un error, igual que `useCancelCobroRep`: aviso ⚠️
 * con el mensaje del backend y el diálogo se cierra (`onSuccess` de la
 * llamada). Ese `400` SÍ guardó `cfdi_cancelacion_solicitada`, así que se
 * releen el listado y el retrieve; nada más cambia (ni desglose, que no trae
 * campos del CFDI, ni CxC, ni póliza, ni pedido).
 *
 * Errores: el mensaje del backend tal cual (`cancelInvoiceErrorMessage`: el
 * `400` de `cfdi` cuando el SAT o Facturama no cancelaron el CFDI o no
 * respondieron, el de `motivo_sat`, o el de `estatus` cuando REP, cobros
 * aplicados o notas de crédito vigentes dependen de la factura), en un toast y
 * en el `onError` de la llamada, para que el diálogo lo muestre también. El de
 * `estatus` trae los pasos numerados: el diálogo los lista y su toast dura más
 * (`invoiceCancelBlockedSteps`). Esos `400` no guardan nada.
 */
export const useCancelInvoice = (invoiceId: number) => {
  const queryClient = useQueryClient();
  const mutationKey = cancelInvoiceMutationKey(invoiceId);
  const { isRunning: isCancelling, isIdle } = useMutationLock(mutationKey);

  const mutation = useMutation<CancelInvoiceResult, unknown, CancelInvoiceVariables>({
    mutationKey,
    mutationFn: async ({ motivo, motivoSat, shownStamped, shownRequested }) => {
      const current = await fetchFreshInvoice(queryClient, invoiceId);
      if (!isInvoiceCancellable(current) || getInvoiceCancelBlockReason(current) !== null) {
        return { outcome: "not-cancellable", invoice: current };
      }
      if (
        stampedSinceShown(current, shownStamped) ||
        requestedSinceShown(current, shownRequested) ||
        isSatCancelMotiveLockedElsewhere(getInvoiceLockedSatCancelMotive(current), motivoSat)
      ) {
        return { outcome: "needs-confirmation", invoice: current };
      }
      const posted = await postInvoiceCancel({ id: invoiceId, motivo, motivoSat });
      return posted.outcome === "requested"
        ? posted
        : { outcome: "cancelled", invoice: posted.invoice };
    },
    onSuccess: (result) => {
      if (result.outcome === "requested") {
        toastWarning(result.message);
        return;
      }
      const { outcome, invoice } = result;
      const label = invoice.folio || `#${invoice.id}`;
      if (outcome === "not-cancellable") {
        toast.error(
          invoice.estatus === INVOICE_STATUS.CANCELADA
            ? `La factura ${label} ya estaba cancelada; no se guardó el motivo.`
            : (getInvoiceCancelBlockReason(invoice) ??
              `La factura ${label} ya no puede cancelarse.`),
        );
        return;
      }
      // El diálogo muestra el aviso y pide confirmar de nuevo; no hay toast.
      if (outcome === "needs-confirmation") return;
      invalidateInvoiceCancelEffects(queryClient, invoice.pedido);
      toast.success(
        isInvoiceCfdiCancelled(invoice)
          ? `Factura ${label} cancelada; su CFDI quedó cancelado ante el SAT.`
          : `Factura ${label} cancelada`,
      );
    },
    onError: (error) => {
      // El `400` de `motivo` lo pinta el diálogo bajo el campo; no cambió nada.
      if (cancelInvoiceMotivoError(error)) return;
      // Los pasos de una factura con documentos vigentes necesitan más tiempo.
      const message = errorMessageOf(error);
      toast.error(message, invoiceCancelErrorToastOptions(message));
      // Sin respuesta del backend (`isActionOutcomeUnknown`, EC-939) la cancelación
      // pudo aplicarse: como `useCancelCobro`, se relee TODO lo que mueve, no solo
      // la factura. El pedido sale del retrieve fresco que dejó el precheck.
      if (isActionOutcomeUnknown(error)) {
        const current = queryClient.getQueryData<Invoice>(
          invoiceRetrieveFreshOptions(invoiceId).queryKey,
        );
        invalidateInvoiceCancelEffects(queryClient, current?.pedido);
      }
    },
    // Si el precheck detuvo la acción, el retrieve ya está fresco en la caché.
    onSettled: (result) => {
      // Solo cambió `cfdi_cancelacion_solicitada`, que traen el listado, el retrieve
      // y la CxC (`motivo_no_cobrable`, que Cobros lee primero, EC-938; y como
      // respaldo `factura_cfdi_cancelacion_solicitada` y `cobrable`, EC-928).
      if (result?.outcome === "requested") {
        queryClient.invalidateQueries({ queryKey: ["invoices"] });
        queryClient.invalidateQueries({ queryKey: ["invoice-detail", invoiceId] });
        queryClient.invalidateQueries({ queryKey: ["accounts-receivable"] });
        return;
      }
      invalidateInvoiceBaseQueries(queryClient, invoiceId, {
        sentRequest: result === undefined || result.outcome === "cancelled",
      });
      // Ante un error, la cancelación pudo quedar en curso (la CxC deja de ser
      // cobrable); el éxito ya la invalida en `onSuccess`.
      if (result === undefined) queryClient.invalidateQueries({ queryKey: ["accounts-receivable"] });
    },
  });

  /**
   * Dispara la cancelación salvo que ya haya una en vuelo para ESTA factura
   * (consulta síncrona a la caché). `shownStamped` / `shownRequested`: si el
   * diálogo mostraba la factura timbrada / la cancelación ya solicitada.
   * `onSuccess` corre solo si terminó sin error y sin pedir reconfirmación
   * (incluida la cancelación solicitada, `requested`, que también cierra el
   * diálogo); `onNeedsConfirmation` recibe la factura fresca cuando se timbró,
   * su cancelación quedó solicitada o su motivo SAT quedó fijo después de
   * abrirlo; `onError`, el mismo
   * mensaje que el toast; `onMotivoError`, el `400` de `motivo` (sin toast).
   */
  const cancel = (
    variables: CancelInvoiceVariables,
    options: {
      onSuccess?: () => void;
      onNeedsConfirmation?: (invoice: Invoice) => void;
      onError?: (message: string) => void;
      onMotivoError?: (message: string) => void;
    } = {},
  ) => {
    if (!isIdle()) return;
    mutation.mutate(variables, {
      onSuccess: (result) =>
        result.outcome === "needs-confirmation"
          ? options.onNeedsConfirmation?.(result.invoice)
          : options.onSuccess?.(),
      onError: (error) => {
        const motivoError = cancelInvoiceMotivoError(error);
        if (motivoError) options.onMotivoError?.(motivoError);
        else options.onError?.(errorMessageOf(error));
      },
    });
  };

  return { cancel, isCancelling, isIdle };
};
