import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { AxiosError } from "axios";
import { patchCachedRowById } from "@/src/utils/cachedRows";
import { handleDrfWriteError } from "@/src/utils/drfWriteErrors";
import { firstDrfMessage } from "@/src/utils/firstDrfMessage";
import { LOCATIONS_KEY } from "../constants/locationsTable";
import { updateLocation } from "../services/actions";
import { Location, LocationPatch } from "../interfaces/location.interface";
import { LOCATION_FORM_FIELDS, LocationFormValues } from "../schemas/location.schema";

interface UpdateLocationPayload {
  id_ubicacion: number;
  /** Solo los campos que cambiaron (los arma el formulario). */
  changes: LocationPatch;
}

type SetLocationError = (
  field: keyof LocationFormValues,
  error: { type?: string; message?: string }
) => void;

export const useUpdateLocation = (setError?: SetLocationError) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id_ubicacion, changes }: UpdateLocationPayload) =>
      updateLocation(id_ubicacion, changes),
    onSuccess: async (saved, { id_ubicacion }) => {
      // La respuesta tiene la forma de la fila (mismo serializer): se escribe en
      // la tabla antes de invalidar, para que reabrir la ubicación muestre lo
      // guardado aunque la lista tarde o falle (EC-1165).
      await patchCachedRowById<Location>(
        queryClient,
        [...LOCATIONS_KEY, "list"],
        id_ubicacion,
        (row) => ({ ...row, ...saved }),
        { idField: "id_ubicacion" }
      );
      queryClient.invalidateQueries({ queryKey: LOCATIONS_KEY });
      toast.success("Ubicación actualizada correctamente");
    },
    onError: (error) => {
      const setFieldError = (field: keyof LocationFormValues, message: string) =>
        setError?.(field, { type: "server", message });
      // Coordenadas repetidas: el backend las rechaza sin nombrar un campo. Se
      // pintan bajo la primera coordenada que el formulario muestra.
      const duplicated =
        error instanceof AxiosError && error.response?.status === 400
          ? firstDrfMessage(error.response.data?.non_field_errors)
          : undefined;
      if (duplicated) setFieldError("pasillo", duplicated);
      toast.error(
        handleDrfWriteError(
          error,
          "Error al actualizar la ubicación",
          LOCATION_FORM_FIELDS,
          setFieldError
        )
      );
    },
  });
};
