import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { updateChartOfAccount } from "../services/actions";
import type { CuentaContableCreate } from "../interfaces/chart-of-account.interface";
import { CHART_OF_ACCOUNTS_KEY_ROOT } from "./useChartOfAccounts";
import { handleDrfWriteError } from "@/src/utils/drfWriteErrors";
import {
  CHART_OF_ACCOUNT_FORM_FIELDS,
  type ChartOfAccountFormField,
} from "../schemas/chart-of-account.schema";

interface UpdateChartOfAccountPayload extends CuentaContableCreate {
  id: number;
}

/**
 * Edición de la cabecera de una cuenta contable (PATCH).
 *
 * El payload no lleva `cuenta_padre` ni `activo`, así que ambos CONSERVAN su
 * valor (ver `updateChartOfAccount`). El 400 de `codigo` duplicado también
 * aplica al editar: se reparte igual que en el alta.
 */
export const useUpdateChartOfAccount = (
  setFieldError?: (field: ChartOfAccountFormField, message: string) => void,
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, ...values }: UpdateChartOfAccountPayload) =>
      updateChartOfAccount(id, values),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CHART_OF_ACCOUNTS_KEY_ROOT });
      toast.success("Cuenta contable actualizada correctamente");
    },
    onError: (error) => {
      toast.error(
        handleDrfWriteError(
          error,
          "Error al actualizar la cuenta contable",
          CHART_OF_ACCOUNT_FORM_FIELDS,
          setFieldError,
        ),
      );
    },
  });
};
