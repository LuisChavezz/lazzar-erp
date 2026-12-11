import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { createSupplierInvoice } from "../services/actions";
import {
  parseSupplierInvoiceError,
  supplierInvoiceErrorToastMessage,
  type ParsedSupplierInvoiceError,
} from "../utils/parseSupplierInvoiceError";
import { invalidateSupplierInvoiceQueries } from "./invalidateSupplierInvoiceQueries";

const FALLBACK = "Error al guardar la factura de proveedor";

/** Sin respuesta legible: el alta pudo haberse guardado (no lleva `Idempotency-Key`). */
const UNKNOWN_OUTCOME =
  "La factura pudo haberse guardado: revisa el listado de facturas de proveedor antes de capturarla otra vez.";

/**
 * Mutación de alta de factura de proveedor. `onServerError` recibe el error ya
 * normalizado para que el formulario lo reparta entre banner, cabecera y
 * renglones.
 *
 * El toast de éxito lo decide la RESPUESTA, no la intención: si la factura quedó
 * `Registrada` se dice que se generó la cuenta por pagar.
 */
/** Llave del alta: con ella en vuelo el asistente no se cierra (`StepWizardDialog`). */
export const createSupplierInvoiceMutationKey = ["create-supplier-invoice"] as const;

export const useCreateSupplierInvoice = (
  onServerError?: (parsed: ParsedSupplierInvoiceError) => void,
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: createSupplierInvoiceMutationKey,
    mutationFn: createSupplierInvoice,
    onSuccess: (factura) => {
      void invalidateSupplierInvoiceQueries(queryClient, factura);
      const etiqueta = factura.folio || `#${factura.id}`;
      toast.success(
        factura.estatus === "Registrada"
          ? `Factura ${etiqueta} registrada: se generó su cuenta por pagar`
          : `Borrador de factura ${etiqueta} guardado`,
      );
    },
    onError: (error) => {
      const parsed = parseSupplierInvoiceError(error, `${FALLBACK}.`, UNKNOWN_OUTCOME);
      onServerError?.(parsed);
      toast.error(supplierInvoiceErrorToastMessage(parsed, FALLBACK));
      // Pudo guardarse: el listado la muestra si quedó registrada.
      if (parsed.unconfirmed) void queryClient.invalidateQueries({ queryKey: ["facturas-proveedor"] });
    },
  });
};
