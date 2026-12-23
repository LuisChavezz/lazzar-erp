import { useMutation, useQueryClient } from "@tanstack/react-query";
import { registerUser } from "../services/actions";
import type { UserFormField, UserFormValues } from "../schemas/user.schema";
import toast from "react-hot-toast";
import { useSessionCompanyId } from "@/src/features/workspace/hooks/useSessionCompany";
import { handleUserWriteError } from "../utils/userWriteError";

export const useRegisterUser = (setFieldError: (field: UserFormField, message: string) => void) => {
  const queryClient = useQueryClient();
  const companyId = useSessionCompanyId();

  return useMutation({
    mutationKey: ["register-user"],
    mutationFn: (values: UserFormValues) =>
      registerUser({
        ...values,
        empresa: companyId!,
      }),

    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["users"] });
      toast.success("Usuario registrado correctamente");
    },

    onError: (error) => {
      toast.error(handleUserWriteError(error, "Error al registrar el usuario", setFieldError));
    },
  });
};
