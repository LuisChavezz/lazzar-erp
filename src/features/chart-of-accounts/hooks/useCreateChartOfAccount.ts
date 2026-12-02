import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { createChartOfAccount } from "../services/actions";
import { CHART_OF_ACCOUNTS_KEY_ROOT } from "./useChartOfAccounts";
import { handleDrfWriteError } from "@/src/utils/drfWriteErrors";
import {
  CHART_OF_ACCOUNT_FORM_FIELDS,
  type ChartOfAccountFormField,
} from "../schemas/chart-of-account.schema";

/**
 * Alta de una cuenta contable.
 *
 * Un 400 pinta cada mensaje bajo su campo —sobre todo el de `codigo`
 * duplicado— y el toast lleva el del backend que no tiene campo; un 403, su
 * motivo (`handleDrfWriteError`).
 *
 * Se invalida por la RAÍZ de la llave: alcanza a este catálogo y al selector de
 * cuentas de la póliza, que cuelga del mismo prefijo.
 */
export const useCreateChartOfAccount = (
  setFieldError?: (field: ChartOfAccountFormField, message: string) => void,
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createChartOfAccount,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: CHART_OF_ACCOUNTS_KEY_ROOT });
      toast.success("Cuenta contable registrada correctamente");
    },
    onError: (error) => {
      toast.error(
        handleDrfWriteError(
          error,
          "Error al registrar la cuenta contable",
          CHART_OF_ACCOUNT_FORM_FIELDS,
          setFieldError,
        ),
      );
    },
  });
};
