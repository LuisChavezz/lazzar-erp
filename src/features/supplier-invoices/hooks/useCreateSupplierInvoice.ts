import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { usePendingCreate, type CreateSubmission, type PendingCreate } from "@/src/hooks/usePendingCreate";
import { pendingCreateCancelledMessage } from "@/src/utils/pendingCreateOutcome";
import { createSupplierInvoice } from "../services/actions";
import type { FacturaProveedor } from "../interfaces/supplier-invoice.interface";
import {
  parseSupplierInvoiceError,
  supplierInvoiceErrorToastMessage,
  type ParsedSupplierInvoiceError,
} from "../utils/parseSupplierInvoiceError";
import { invalidateSupplierInvoiceQueries } from "./invalidateSupplierInvoiceQueries";

const FALLBACK = "Error al guardar la factura de proveedor";

/**
 * Sin respuesta legible: la factura pudo haberse registrado. Desde EC-1098 el
 * alta lleva `Idempotency-Key`, así que «Reintentar envío» no la duplica.
 */
export const SUPPLIER_INVOICE_UNKNOWN_OUTCOME =
  "La factura de proveedor pudo haberse registrado: usa «Reintentar envío», no la registra dos veces.";

/** El error de un alta, normalizado como lo reparte el formulario. */
export const parseSupplierInvoiceCreateError = (error: unknown): ParsedSupplierInvoiceError =>
  parseSupplierInvoiceError(error, `${FALLBACK}.`, SUPPLIER_INVOICE_UNKNOWN_OUTCOME);

/**
 * Lo que sigue a la respuesta del alta o de su reenvío. El toast lo decide la
 * RESPUESTA, no la intención: si la factura quedó `Registrada` se dice que se
 * generó la cuenta por pagar. El reenvío trae la factura en su estado ACTUAL:
 * si ya se canceló, lo dice.
 */
const announceCreated = (queryClient: QueryClient, factura: FacturaProveedor) => {
  void invalidateSupplierInvoiceQueries(queryClient, factura);
  if (factura.estatus === "Cancelada") {
    toast(pendingCreateCancelledMessage("factura de proveedor"), { icon: "ℹ️" });
    return;
  }
  const etiqueta = factura.folio || `#${factura.id}`;
  toast.success(
    factura.estatus === "Registrada"
      ? `Factura ${etiqueta} registrada: se generó su cuenta por pagar`
      : `Borrador de factura ${etiqueta} guardado`,
  );
};

/** Llave del alta: con ella en vuelo el asistente no se cierra (`StepWizardDialog`). */
export const createSupplierInvoiceMutationKey = ["create-supplier-invoice"] as const;

/**
 * Mutación de alta de factura de proveedor (primer envío; ver
 * `useSupplierInvoicePendingCreate`). `onServerError` recibe el error ya
 * normalizado para que el formulario lo reparta entre banner, cabecera y
 * renglones.
 */
export const useCreateSupplierInvoice = (
  onServerError?: (parsed: ParsedSupplierInvoiceError) => void,
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: createSupplierInvoiceMutationKey,
    mutationFn: (submission: CreateSubmission) => createSupplierInvoice(submission),
    onSuccess: (factura) => announceCreated(queryClient, factura),
    onError: (error) => {
      const parsed = parseSupplierInvoiceCreateError(error);
      onServerError?.(parsed);
      toast.error(supplierInvoiceErrorToastMessage(parsed, FALLBACK));
      // Pudo guardarse: el listado la muestra si quedó registrada.
      if (parsed.unconfirmed) void queryClient.invalidateQueries({ queryKey: ["facturas-proveedor"] });
    },
  });
};

/**
 * Lo que guarda el envío pendiente: la recepción facturada, para repartir el
 * rechazo de un reenvío solo en el formulario de esa misma recepción (el
 * diálogo se pudo cerrar y reabrir con otra).
 */
export interface SupplierInvoicePendingMeta {
  recepcion: number;
}

/** El formulario montado: su recepción y su reparto de errores (EC-1098). */
export interface SupplierInvoiceRetryTarget {
  recepcion: number;
  apply: (error: unknown) => void;
}

/**
 * Reparte el rechazo de "Reintentar envío" en el formulario montado solo si es
 * de la misma recepción; si no, queda el toast del `onFailed` del hook.
 */
export const applySupplierInvoiceRetryFailure = (
  target: SupplierInvoiceRetryTarget | null,
  error: unknown,
  { recepcion }: SupplierInvoicePendingMeta,
) => {
  if (target && target.recepcion === recepcion) target.apply(error);
};

/**
 * El alta de factura de proveedor PENDIENTE (EC-1098, `usePendingCreate`): vive
 * en `SupplierInvoiceList`, fuera del diálogo, así que cerrarlo y volver a
 * abrirlo no la borra. "Reintentar envío" reenvía el mismo cuerpo con la misma
 * clave y responde la factura ya creada (`201`, como el alta). `onCreated`
 * recibe esa factura, como tras el alta normal (cierra el diálogo).
 */
export const useSupplierInvoicePendingCreate = ({
  onCreated,
}: {
  onCreated: (factura: FacturaProveedor) => void;
}) => {
  const queryClient = useQueryClient();
  return usePendingCreate<FacturaProveedor, SupplierInvoicePendingMeta>({
    mutationKey: createSupplierInvoiceMutationKey,
    documento: "factura de proveedor",
    send: createSupplierInvoice,
    // Pudo registrarse (y, si se registraba, con su CxP): sin la respuesta no
    // se sabe ni el estatus ni la OC, así que se releen ambos casos.
    refresh: () => {
      void queryClient.invalidateQueries({ queryKey: ["facturas-proveedor"] });
      void queryClient.invalidateQueries({ queryKey: ["cuentas-por-pagar"] });
    },
    onCreated: (factura) => {
      announceCreated(queryClient, factura);
      onCreated(factura);
    },
    onFailed: (error) =>
      toast.error(supplierInvoiceErrorToastMessage(parseSupplierInvoiceCreateError(error), FALLBACK)),
  });
};

export type SupplierInvoicePendingCreate = PendingCreate<FacturaProveedor, SupplierInvoicePendingMeta>;
