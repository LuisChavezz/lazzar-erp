import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AxiosError } from "axios";
import toast from "react-hot-toast";
import { patchCachedRowById } from "@/src/utils/cachedRows";
import { drfActionErrorMessage, handleDrfWriteError } from "@/src/utils/drfWriteErrors";
import { updateCurrency } from "../services/actions";
import { Currency, CurrencyPatch } from "../interfaces/currency.interface";
import { CURRENCY_FORM_FIELDS, type CurrencyFormField } from "../schemas/currency.schema";

const ERROR_MESSAGE = "Error al actualizar la moneda";
const NOT_FOUND_MESSAGE = "La moneda ya no existe o cambió de código. Actualiza la lista.";

interface UpdateCurrencyPayload {
  id: number;
  /** Código con que se abrió la moneda. */
  codigoIso: string;
  /** Solo los campos que cambiaron (los arma el formulario). */
  changes: CurrencyPatch;
}

export const useUpdateCurrency = (
  setFieldError?: (field: CurrencyFormField, message: string) => void
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ codigoIso, changes }: UpdateCurrencyPayload) =>
      updateCurrency(codigoIso, changes),
    onSuccess: async (saved, { id }) => {
      // La respuesta tiene la forma de la fila (mismo serializer): se escribe antes
      // de invalidar, para que reabrir la moneda muestre lo guardado aunque la lista
      // tarde o falle (EC-1165).
      await patchCachedRowById<Currency>(queryClient, ["currencies"], id, (row) => ({
        ...row,
        ...saved,
      }));
      queryClient.invalidateQueries({ queryKey: ["currencies"] });
      toast.success("Moneda actualizada correctamente");
    },
    onError: (error) => {
      // Un 400 solo de campos visibles avisa con el texto general: el motivo va bajo el
      // campo. Lo que no es un 400 conserva el suyo (p. ej. un 409).
      const fallback =
        error instanceof AxiosError && error.response?.status === 400
          ? ERROR_MESSAGE
          : drfActionErrorMessage(error, ERROR_MESSAGE, NOT_FOUND_MESSAGE);
      toast.error(handleDrfWriteError(error, fallback, CURRENCY_FORM_FIELDS, setFieldError));
    },
  });
};
