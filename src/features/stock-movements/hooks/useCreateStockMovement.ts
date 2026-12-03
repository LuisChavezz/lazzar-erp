import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { invalidateStockQueries } from "@/src/features/stock/utils/invalidateStockQueries";
import { AxiosError } from "axios";
import { firstDrfMessage } from "@/src/utils/firstDrfMessage";
import { createStockMovement } from "../services/actions";
import {
  parseStockMovementError,
  type StockMovementFieldErrors,
} from "../utils/parseStockMovementError";

/**
 * Error de `pedido` normalizado a partir del contrato del backend:
 * `400` con `{ pedido: msg }` (pedido inexistente/inválido para el movimiento).
 * Sigue el mismo patrón que `parseCreateInvoiceError` (invoicing) — el pedido
 * no es un campo del formulario, así que su error no pasa por el mapeo
 * genérico de `setError`, sino que el hook de formulario lo lee directamente
 * a partir del error capturado en el `catch` de su envío.
 */
export const parseStockMovementPedidoError = (error: unknown): { message: string } | null => {
  if (error instanceof AxiosError) {
    const status = error.response?.status;
    const data = error.response?.data as { pedido?: string | string[] } | undefined;

    if (status === 400 && data?.pedido) {
      const message = firstDrfMessage(data.pedido);
      if (message) return { message };
    }
  }
  return null;
};

/**
 * Alta de un movimiento de stock. `onFieldErrors` recibe los errores del 400 ya
 * traducidos a campos del formulario (`parseStockMovementError`); el toast se
 * arma aquí con todos los mensajes, incluido el de `pedido`.
 */
export const useCreateStockMovement = (onFieldErrors?: (errors: StockMovementFieldErrors) => void) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createStockMovement,
    onSuccess: () => {
      // Entrada, salida o ajuste: cambia existencias, no solo el historial.
      void invalidateStockQueries(queryClient);
      toast.success("Movimiento de stock registrado correctamente");
    },
    onError: (error) => {
      if (error instanceof AxiosError) {
        const statusCode = error.response?.status;
        const data = error.response?.data;

        if (statusCode === 400 && data && typeof data === "object") {
          const { fieldErrors, messages } = parseStockMovementError(data);
          if (Object.keys(fieldErrors).length > 0) onFieldErrors?.(fieldErrors);
          toast.error(
            messages.length > 0
              ? messages.join("\n")
              : "Error de validación al registrar el movimiento de stock",
          );
        } else {
          toast.error(
            firstDrfMessage((error.response?.data as { detail?: unknown } | undefined)?.detail) ??
              "Error al registrar el movimiento de stock",
          );
        }
      } else {
        toast.error("Error al registrar el movimiento de stock");
      }
    },
  });
};
