import { useMutation, useQueryClient } from "@tanstack/react-query";
import { updateUser as updateUserService } from "../services/actions";
import { UserFormValues, UserUpdateValues } from "../schemas/user.schema";
import toast from "react-hot-toast";
import { AxiosError } from "axios";
import { useSessionCompanyId } from "@/src/features/workspace/hooks/useSessionCompany";
import { firstNestedFieldMessage } from "@/src/utils/firstDrfMessage";

interface UpdateUserVariables {
  id: number;
  values: UserUpdateValues;
}

type SetUserError = (
  field: keyof UserFormValues,
  error: { type?: string; message?: string }
) => void;

export const useUpdateUser = (setError?: SetUserError) => {
  const queryClient = useQueryClient();
  const companyId = useSessionCompanyId();

  return useMutation({
    mutationKey: ["update-user"],
    mutationFn: ({ id, values }: UpdateUserVariables) =>
      updateUserService(id, {
        ...values,
        empresa: companyId!,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
      toast.success("Usuario actualizado correctamente");
    },
    onError: (error) => {
      if (error instanceof AxiosError && setError) {
        const statusCode = error.response?.status;
        const data = error.response?.data;

        if (statusCode === 400 && data) {
          const validationErrors = data as Record<string, string[]>;

          Object.keys(validationErrors).forEach((key) => {
            const fieldKey = key as keyof UserFormValues;
            const errorMessage = firstNestedFieldMessage(validationErrors[key]);

            if (errorMessage) {
              setError(fieldKey, {
                type: "server",
                message: errorMessage,
              });
            }
          });
        } else {
          toast.error("Error al actualizar el usuario");
        }
      } else {
        toast.error("Ocurrió un error inesperado");
      }
    },
  });
}
