import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AxiosError } from "axios";
import toast from "react-hot-toast";
import { patchCachedRowById } from "@/src/utils/cachedRows";
import { drfActionErrorMessage, handleDrfWriteError } from "@/src/utils/drfWriteErrors";
import { updateSerieFolio } from "../services/actions";
import { SerieFolio, SerieFolioPatch } from "../interfaces/serie-folio.interface";
import { SERIE_FOLIO_FORM_FIELDS, type SerieFolioFormField } from "../schemas/serie-folio.schema";

const ERROR_MESSAGE = "Error al actualizar la serie y folio";
const NOT_FOUND_MESSAGE = "La serie ya no existe. Actualiza la lista.";

interface UpdateSerieFolioPayload {
  id_serie_folio: number;
  /** Solo los campos que cambiaron (los arma el formulario). */
  changes: SerieFolioPatch;
}

export const useUpdateSerieFolio = (
  setFieldError?: (field: SerieFolioFormField, message: string) => void
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id_serie_folio, changes }: UpdateSerieFolioPayload) =>
      updateSerieFolio(id_serie_folio, changes),
    onSuccess: async (saved, { id_serie_folio }) => {
      // La respuesta tiene la forma de la fila (mismo serializer): se escribe antes
      // de invalidar, para que reabrir la serie muestre lo guardado aunque la lista
      // tarde o falle (EC-1165).
      await patchCachedRowById<SerieFolio>(
        queryClient,
        ["series-folios"],
        id_serie_folio,
        (row) => ({ ...row, ...saved }),
        { idField: "id_serie_folio" }
      );
      queryClient.invalidateQueries({ queryKey: ["series-folios"] });
      toast.success("Serie y folio actualizados correctamente");
    },
    onError: (error) => {
      // Un 400 solo de campos visibles avisa con el texto general: el motivo va bajo el
      // campo. Lo que no es un 400 conserva el suyo (p. ej. un 409).
      const fallback =
        error instanceof AxiosError && error.response?.status === 400
          ? ERROR_MESSAGE
          : drfActionErrorMessage(error, ERROR_MESSAGE, NOT_FOUND_MESSAGE);
      toast.error(handleDrfWriteError(error, fallback, SERIE_FOLIO_FORM_FIELDS, setFieldError));
    },
  });
};
