import { type QueryClient, useMutation, useQueryClient } from "@tanstack/react-query";
import { AxiosError } from "axios";
import toast from "react-hot-toast";
import { registerPendingInvoice } from "../services/actions";
import {
  REGISTER_PENDING_INVOICE_FIELDS,
  type RegisterPendingInvoiceFormValues,
} from "../schemas/register-pending-invoice.schema";
import type { RegisterPendingInvoiceResponse } from "../interfaces/register-pending-invoice.interface";
import { invalidatePedidoProgress } from "@/src/features/orders/hooks/invalidatePedidoProgress";
import { INVOICE_STATUS } from "@/src/features/invoicing/constants/invoiceStatus";
import { usePendingCreate, type CreateSubmission, type PendingCreate } from "@/src/hooks/usePendingCreate";
import { isCreateOutcomeUnknown } from "@/src/utils/actionOutcome";
import { handleDrfWriteError } from "@/src/utils/drfWriteErrors";
import { firstDrfMessage } from "@/src/utils/firstDrfMessage";
import { formatMoneyValueOrDash } from "@/src/utils/formatCurrency";
import {
  pendingCreateCancelledMessage,
  pendingCreateUnconfirmedMessage,
} from "@/src/utils/pendingCreateOutcome";

/**
 * Campos del formulario que pueden recibir un error de campo del backend.
 * `empresa` y `sucursal` (que el `400` también puede devolver) NO son campos del
 * formulario —se resuelven en el servidor—, así que sus mensajes solo se
 * muestran vía toast, nunca se mapean a un campo.
 */
export type RegisterPendingInvoiceField = keyof RegisterPendingInvoiceFormValues;

type SetRegisterPendingInvoiceError = (
  field: RegisterPendingInvoiceField,
  message: string,
) => void;

const GENERIC_ERROR = "No se pudo registrar la factura. Intenta de nuevo.";

/**
 * Lo que se guarda del envío (el `meta` de `usePendingCreate`) para nombrarlo en
 * el aviso del envío pendiente: al cerrar y volver a abrir el diálogo, el
 * formulario arranca vacío y no muestra qué va a reenviar «Reintentar envío».
 */
export interface RegisterPendingInvoiceSentSummary {
  cliente: string;
  total: string;
  moneda: string | null;
  referencia: string | null;
}

/** "Cliente · $116.00 · ref. PENDIENTE-JULIO". */
export const describeRegisterPendingInvoiceSubmission = (summary: RegisterPendingInvoiceSentSummary): string =>
  [
    summary.cliente,
    formatMoneyValueOrDash(summary.total, summary.moneda),
    summary.referencia ? `ref. ${summary.referencia}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

/**
 * Texto de un error del alta, y reparto de los errores de campo de un `400` en
 * el formulario (`setError`, el `setServerFieldError` de `useFormFieldErrors`).
 *
 * - Sin respuesta legible (red, timeout, 5xx): la factura pudo registrarse; el
 *   envío queda pendiente de «Reintentar envío» (EC-1110).
 * - `400` con cuerpo de objeto: `handleDrfWriteError`; cada llave que es campo
 *   del formulario (`REGISTER_PENDING_INVOICE_FIELDS`) se pinta bajo su campo y
 *   el texto lleva lo que no tiene campo (`empresa`, `sucursal`,
 *   `non_field_errors`, `detail`).
 * - Cualquier otro: el `detail`, o el cuerpo en lista sin llave (los `409` de
 *   finanzas: `operacion_concurrente`, `registro_duplicado`), tal cual.
 */
export const registerPendingInvoiceErrorText = (
  error: unknown,
  setError?: SetRegisterPendingInvoiceError,
): string => {
  if (!(error instanceof AxiosError)) return GENERIC_ERROR;
  if (isCreateOutcomeUnknown(error)) return pendingCreateUnconfirmedMessage(error, "factura");
  const statusCode = error.response?.status;
  const data = error.response?.data;
  if (statusCode === 400 && data && typeof data === "object" && !Array.isArray(data)) {
    return handleDrfWriteError(
      error,
      "Error de validación al registrar la factura",
      REGISTER_PENDING_INVOICE_FIELDS,
      setError,
    );
  }
  if (Array.isArray(data)) return firstDrfMessage(data) ?? GENERIC_ERROR;
  return firstDrfMessage((data as { detail?: unknown } | undefined)?.detail) ?? GENERIC_ERROR;
};

/**
 * Lo que mueve el alta: la lista real de CxC (`useCuentasPorCobrar` usa una
 * llave con prefijo `["accounts-receivable"]`, que esta invalidación cubre), la
 * de facturas (se crea una) y el avance de los pedidos.
 */
const refreshRegisterEffects = (queryClient: QueryClient) => {
  void queryClient.invalidateQueries({ queryKey: ["accounts-receivable"] });
  void queryClient.invalidateQueries({ queryKey: ["invoices"] });
  void invalidatePedidoProgress(queryClient);
};

/**
 * Lo que sigue a un `201`, del alta o de su reenvío. El reenvío trae la factura
 * en su estado ACTUAL: si ya se canceló, lo dice en vez de darla por creada.
 * `poliza` (`null` si la empresa no contabiliza) no se lee.
 */
const announceRegistered = (queryClient: QueryClient, response: RegisterPendingInvoiceResponse) => {
  refreshRegisterEffects(queryClient);
  if (response.factura.estatus === INVOICE_STATUS.CANCELADA) {
    toast(pendingCreateCancelledMessage("factura"), { icon: "ℹ️" });
  } else {
    toast.success("Factura pendiente por cobrar registrada correctamente");
  }
};

/**
 * Llave de la mutación: el diálogo la consulta (`isMutating`) para no cerrarse
 * mientras un alta sigue en vuelo, aunque se haya remontado (mismo candado que
 * `CreateInvoiceDialog`). La comparte «Reintentar envío».
 */
export const registerPendingInvoiceMutationKey = ["register-pending-invoice"] as const;

/**
 * useRegisterPendingInvoice
 *
 * Mutación para `POST /finanzas/facturas/registrar-pendiente-cobro/` con su
 * envío (clave y cuerpo ya serializado, de `useRegisterPendingInvoicePendingCreate`).
 * La invalidación de la lista y el toast viven aquí; el formulario decide con el
 * error qué hacer con el envío pendiente (`markLost` o `clear`).
 */
export const useRegisterPendingInvoice = (
  setError?: SetRegisterPendingInvoiceError,
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: registerPendingInvoiceMutationKey,
    mutationFn: (submission: CreateSubmission) => registerPendingInvoice(submission),
    onSuccess: (response) => announceRegistered(queryClient, response),
    onError: (error) => {
      // Sin respuesta, la factura pudo registrarse: se relee todo.
      if (isCreateOutcomeUnknown(error)) refreshRegisterEffects(queryClient);
      toast.error(registerPendingInvoiceErrorText(error, setError));
    },
  });
};

/**
 * El alta PENDIENTE de factura por cobrar (EC-1110, `usePendingCreate`): vive en
 * `RegisterPendingInvoiceDialog`, que sigue montado con el diálogo cerrado (es
 * su botón), así que cerrar y volver a abrir no la borra. «Reintentar envío»
 * reenvía el mismo cuerpo con la misma clave; si la factura quedó registrada,
 * `onDone` cierra el diálogo.
 */
export const useRegisterPendingInvoicePendingCreate = ({ onDone }: { onDone?: () => void } = {}) => {
  const queryClient = useQueryClient();
  return usePendingCreate<RegisterPendingInvoiceResponse, RegisterPendingInvoiceSentSummary>({
    mutationKey: registerPendingInvoiceMutationKey,
    documento: "factura",
    send: registerPendingInvoice,
    refresh: () => refreshRegisterEffects(queryClient),
    onCreated: (response) => announceRegistered(queryClient, response),
    onFailed: (error) => toast.error(registerPendingInvoiceErrorText(error)),
    onDone,
  });
};

export type RegisterPendingInvoicePendingCreate = PendingCreate<
  RegisterPendingInvoiceResponse,
  RegisterPendingInvoiceSentSummary
>;
