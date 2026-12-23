import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AxiosError } from "axios";
import toast from "react-hot-toast";
import { drfActionErrorMessage, handleDrfWriteError } from "@/src/utils/drfWriteErrors";
import { createCurrency } from "../services/actions";
import { CURRENCY_FORM_FIELDS, type CurrencyFormField } from "../schemas/currency.schema";

const ERROR_MESSAGE = "Error al crear la moneda";

export const useCreateCurrency = (
  setFieldError?: (field: CurrencyFormField, message: string) => void
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createCurrency,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["currencies"] });
      toast.success("Moneda creada correctamente");
    },
    onError: (error) => {
      // Un 400 solo de campos visibles avisa con el texto general: el motivo va bajo el
      // campo. Lo que no es un 400 conserva el suyo (p. ej. un 409).
      const fallback =
        error instanceof AxiosError && error.response?.status === 400
          ? ERROR_MESSAGE
          : drfActionErrorMessage(error, ERROR_MESSAGE, ERROR_MESSAGE);
      toast.error(handleDrfWriteError(error, fallback, CURRENCY_FORM_FIELDS, setFieldError));
    },
  });
};
