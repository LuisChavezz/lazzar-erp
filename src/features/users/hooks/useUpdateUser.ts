import { useMutation, useQueryClient } from "@tanstack/react-query";
import { updateUser as updateUserService } from "../services/actions";
import type { UserFormField, UserUpdateValues } from "../schemas/user.schema";
import toast from "react-hot-toast";
import { useSessionCompanyId } from "@/src/features/workspace/hooks/useSessionCompany";
import { handleUserWriteError } from "../utils/userWriteError";

interface UpdateUserVariables {
  id: number;
  values: UserUpdateValues;
}

export const useUpdateUser = (setFieldError: (field: UserFormField, message: string) => void) => {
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
      toast.error(handleUserWriteError(error, "Error al actualizar el usuario", setFieldError));
    },
  });
};
