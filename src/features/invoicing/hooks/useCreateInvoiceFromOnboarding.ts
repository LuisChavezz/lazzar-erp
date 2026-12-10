import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import toast from "react-hot-toast";
import { isCreateOutcomeUnknown } from "@/src/utils/actionOutcome";
import { readableTextBody } from "@/src/utils/requestFailureMessage";
import { usePendingCreate, type CreateSubmission, type PendingCreate } from "@/src/hooks/usePendingCreate";
import {
  pendingCreateCancelledMessage,
  pendingCreateUnconfirmedMessage,
} from "@/src/utils/pendingCreateOutcome";
import { ORDERS_QUERY_KEY } from "@/src/features/orders/constants/ordersQueryKeys";
import { pedidoDetailQueryKey } from "@/src/features/orders/hooks/usePedidoDetail";
import { pedidoTrazabilidadQueryKey } from "@/src/features/orders/hooks/usePedidoTrazabilidad";
import { pedidoDocumentosQueryKey } from "@/src/features/orders/hooks/usePedidoDocumentos";
import { createInvoiceFromOnboarding } from "../services/actions";
import type { Invoice } from "../interfaces/invoice.interface";
import { INVOICE_STATUS } from "../constants/invoiceStatus";
import { invoiceOnboardingQueryKey } from "./useInvoiceOnboarding";

const GENERIC_ERROR = "No se pudo crear la factura. Intenta de nuevo.";

/**
 * Mensaje del backend cuando una talla pide más piezas de las que le quedan
 * ("PLAYERA talla M: pendientes 2, solicitadas 5."). Es la señal de DATO
 * DESACTUALIZADO: otra factura tomó esas piezas entre la carga del paso y el
 * envío. Se recarga el onboarding y se deja reintentar (precedente de picking).
 */
const STALE_PENDING_RE = /pendientes \d+, solicitadas \d+/i;

export interface CreateInvoiceError {
  /** Mensajes del backend, tal cual (puede haber uno por talla rechazada). */
  messages: string[];
  /** ¿Las piezas pendientes cambiaron mientras se capturaba? */
  isStalePending: boolean;
  /**
   * El backend no respondió (`isCreateOutcomeUnknown`: red, timeout o 5xx): la
   * factura pudo haberse registrado. El envío queda pendiente de «Reintentar
   * envío» con la misma `Idempotency-Key` (EC-1082).
   */
  unconfirmed?: boolean;
}

/**
 * Junta TODOS los mensajes de un valor de error DRF: string, lista de strings
 * (un mensaje por talla) u objetos anidados (errores de campo de un
 * `ListSerializer`, uno por línea enviada). `firstDrfMessage` solo devuelve el
 * primero, y aquí cada talla rechazada debe verse.
 */
const collectMessages = (value: unknown): string[] => {
  if (typeof value === "string") return value.length > 0 ? [value] : [];
  if (Array.isArray(value)) return value.flatMap(collectMessages);
  if (value && typeof value === "object") {
    return Object.values(value as Record<string, unknown>).flatMap(collectMessages);
  }
  return [];
};

/**
 * Normaliza el error del POST juntando los mensajes de TODO el cuerpo JSON, sea
 * cual sea la llave: los `400` del servicio vienen bajo `factura_detalles` (un
 * mensaje por talla rechazada) o `pedido`, pero la vista también rechaza con
 * `empresa`, `sucursal` o `serie_folio`; un choque de concurrencia llega como
 * `409` con una lista en la raíz; el `404`, con `detail`. Los mensajes se
 * muestran TAL CUAL. Un cuerpo que no es JSON (p. ej. una página HTML de error
 * del servidor) no se muestra: cae al mensaje genérico.
 */
export const parseCreateInvoiceError = (error: unknown): CreateInvoiceError => {
  if (isAxiosError(error)) {
    // Sin respuesta legible (red, timeout, 5xx): pudo registrarse. Nunca el
    // texto crudo de axios ("Network Error", "timeout of 30000ms exceeded").
    if (isCreateOutcomeUnknown(error)) {
      return {
        messages: [pendingCreateUnconfirmedMessage(error, "factura")],
        isStalePending: false,
        unconfirmed: true,
      };
    }
    const data = error.response?.data as unknown;
    const messages = data && typeof data === "object" ? collectMessages(data) : [];
    if (messages.length > 0) {
      return {
        messages,
        isStalePending: messages.some((message) => STALE_PENDING_RE.test(message)),
      };
    }
    const text = readableTextBody(data);
    if (text) return { messages: [text], isStalePending: false };
  }
  return { messages: [GENERIC_ERROR], isStalePending: false };
};

/**
 * Llave de la mutación del alta: no es una llave de consulta. Permite saber de
 * forma síncrona si hay un alta en vuelo (`queryClient.isMutating`), p. ej.
 * para no dejar cerrar el asistente a media petición. La comparte el reenvío
 * de `useInvoicePendingCreate`.
 */
export const createInvoiceFromOnboardingMutationKey = ["create-invoice-onboarding"] as const;

/**
 * Lo que cambia con una factura nueva: el listado de facturas, lo pendiente
 * por facturar de los pedidos, y los pedidos (su detalle 360° lista sus
 * documentos). Con el pedido conocido se releen también sus llaves propias.
 * Los detalles de factura en caché no se tocan: una factura NUEVA no modifica
 * ninguna existente. Tampoco cuentas por cobrar: un Borrador no genera CxC.
 */
const refreshInvoiceEffects = (queryClient: QueryClient, pedidoId?: number) => {
  void queryClient.invalidateQueries({ queryKey: ["invoices"] });
  if (pedidoId) {
    void queryClient.invalidateQueries({ queryKey: invoiceOnboardingQueryKey(pedidoId) });
    void queryClient.invalidateQueries({ queryKey: pedidoDetailQueryKey(pedidoId) });
    void queryClient.invalidateQueries({ queryKey: pedidoTrazabilidadQueryKey(pedidoId) });
    void queryClient.invalidateQueries({ queryKey: pedidoDocumentosQueryKey(pedidoId) });
  } else {
    // Sin respuesta no se sabe de qué pedido: todo el onboarding.
    void queryClient.invalidateQueries({ queryKey: ["invoice-onboarding"] });
  }
  // Prefijo: alcanza también las variantes con filtros de la lista.
  void queryClient.invalidateQueries({ queryKey: ORDERS_QUERY_KEY });
};

/**
 * Lo que sigue a la respuesta del alta o de su reenvío. El reenvío trae la
 * factura en su estado ACTUAL (nucleo-erp#1814): si ya se canceló, lo dice en
 * vez de darla por creada.
 */
const announceInvoiceCreated = (queryClient: QueryClient, invoice: Invoice) => {
  refreshInvoiceEffects(queryClient, invoice.pedido);
  if (invoice.estatus === INVOICE_STATUS.CANCELADA) {
    toast(pendingCreateCancelledMessage("factura"), { icon: "ℹ️" });
  } else {
    toast.success(`Factura ${invoice.folio} creada como Borrador`);
  }
};

/**
 * Crea una factura parcial (Borrador) desde el onboarding con su envío (clave
 * y cuerpo ya serializado, de `useInvoicePendingCreate`). El error NO se
 * notifica aquí: el paso lo muestra en línea.
 */
export const useCreateInvoiceFromOnboarding = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: createInvoiceFromOnboardingMutationKey,
    mutationFn: (submission: CreateSubmission) => createInvoiceFromOnboarding(submission),
    onSuccess: (invoice) => announceInvoiceCreated(queryClient, invoice),
    onError: (error) => {
      if (isCreateOutcomeUnknown(error)) refreshInvoiceEffects(queryClient);
    },
  });
};

/**
 * El alta de factura PENDIENTE (EC-1082, `usePendingCreate`): vive en
 * `InvoiceList`, fuera del diálogo, así que cerrar y volver a abrir no la
 * borra. "Reintentar envío" reenvía el mismo cuerpo con la misma clave; si la
 * factura quedó registrada, `onDone` cierra el diálogo.
 */
export const useInvoicePendingCreate = ({ onDone }: { onDone?: () => void } = {}) => {
  const queryClient = useQueryClient();
  return usePendingCreate<Invoice, null>({
    mutationKey: createInvoiceFromOnboardingMutationKey,
    documento: "factura",
    send: createInvoiceFromOnboarding,
    refresh: () => refreshInvoiceEffects(queryClient),
    onCreated: (invoice) => announceInvoiceCreated(queryClient, invoice),
    onFailed: (error) => toast.error(parseCreateInvoiceError(error).messages.join("\n")),
    onDone,
  });
};

export type InvoicePendingCreate = PendingCreate<Invoice, null>;
