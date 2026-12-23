import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AxiosError } from "axios";
import toast from "react-hot-toast";
import { drfActionErrorMessage, handleDrfWriteError } from "@/src/utils/drfWriteErrors";
import { createSerieFolio } from "../services/actions";
import { SERIE_FOLIO_FORM_FIELDS, type SerieFolioFormField } from "../schemas/serie-folio.schema";

const ERROR_MESSAGE = "Error al registrar la serie y folio";

export const useCreateSerieFolio = (
  setFieldError?: (field: SerieFolioFormField, message: string) => void
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createSerieFolio,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["series-folios"] });
      toast.success("Serie y folio registrados correctamente");
    },
    onError: (error) => {
      // Un 400 solo de campos visibles avisa con el texto general: el motivo va bajo el
      // campo. Lo que no es un 400 conserva el suyo (p. ej. un 409).
      const fallback =
        error instanceof AxiosError && error.response?.status === 400
          ? ERROR_MESSAGE
          : drfActionErrorMessage(error, ERROR_MESSAGE, ERROR_MESSAGE);
      toast.error(handleDrfWriteError(error, fallback, SERIE_FOLIO_FORM_FIELDS, setFieldError));
    },
  });
};
