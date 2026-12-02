import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { handleDrfWriteError } from "@/src/utils/drfWriteErrors";
import { invalidateCobroBankAccountData } from "@/src/features/collections/hooks/cobroQueryCache";
import { createBankAccount } from "../services/actions";
import {
  BANK_ACCOUNT_FORM_FIELDS,
  type BankAccountFormField,
} from "../schemas/bank-account.schema";
import { BANK_ACCOUNTS_KEY_ROOT } from "./useBankAccounts";

/**
 * Alta de una cuenta bancaria. Un 400 pinta cada mensaje bajo su campo y el
 * toast lleva el del backend que no tiene campo; un 403, su motivo
 * (`handleDrfWriteError`). Invalida por la raíz: listado y selectores.
 */
export const useCreateBankAccount = (
  setFieldError?: (field: BankAccountFormField, message: string) => void,
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createBankAccount,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: BANK_ACCOUNTS_KEY_ROOT });
      // Una moneda nueva aparece en el resumen de Cobros (EC-746).
      void invalidateCobroBankAccountData(queryClient);
      toast.success("Cuenta bancaria registrada correctamente");
    },
    onError: (error) => {
      toast.error(
        handleDrfWriteError(
          error,
          "Error al registrar la cuenta bancaria",
          BANK_ACCOUNT_FORM_FIELDS,
          setFieldError,
        ),
      );
    },
  });
};
