import { useMutation, useQueryClient } from "@tanstack/react-query";
import { updateArea } from "../services/actions";
import { AreaFormValues } from "../schemas/area.schema";
import { AreaCreate } from "../interfaces/area.interface";
import toast from "react-hot-toast";
import { AxiosError } from "axios";
import { firstNestedFieldMessage } from "@/src/utils/firstDrfMessage";

interface UpdateAreaPayload extends AreaCreate {
  id: number;
}

type SetAreaError = (
  field: keyof AreaFormValues,
  error: { type?: string; message?: string }
) => void;

export const useUpdateArea = (setError?: SetAreaError) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, ...values }: UpdateAreaPayload) => updateArea(id, values),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["areas"] });
      // `area_nombre` viaja en el selector de puestos (EC-1036).
      queryClient.invalidateQueries({ queryKey: ["positions"] });
      toast.success("Área actualizada correctamente");
    },
    onError: (error) => {
      if (error instanceof AxiosError && setError) {
        const statusCode = error.response?.status;
        const data = error.response?.data;

        if (statusCode === 400 && data) {
          const validationErrors = data as Record<string, string[]>;

          Object.keys(validationErrors).forEach((key) => {
            const fieldKey = key as keyof AreaFormValues;
            const errorMessage = firstNestedFieldMessage(validationErrors[key]);

            if (errorMessage) {
              setError(fieldKey, {
                type: "server",
                message: errorMessage,
              });
            }
          });
        }
      }
      toast.error("Error al actualizar el área");
    },
  });
};
