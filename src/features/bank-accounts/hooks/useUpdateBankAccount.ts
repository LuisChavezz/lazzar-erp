import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { handleDrfWriteError } from "@/src/utils/drfWriteErrors";
import { invalidateCobroBankAccountData } from "@/src/features/collections/hooks/cobroQueryCache";
import { updateBankAccount } from "../services/actions";
import { CuentaBancariaCreate } from "../interfaces/bank-account.interface";
import {
  BANK_ACCOUNT_FORM_FIELDS,
  type BankAccountFormField,
} from "../schemas/bank-account.schema";
import { BANK_ACCOUNTS_KEY_ROOT } from "./useBankAccounts";

interface UpdateBankAccountPayload extends CuentaBancariaCreate {
  id: number;
}

/**
 * Edición de una cuenta bancaria (PATCH). Mismo manejo de errores que el alta:
 * cambiar la moneda de una cuenta con operaciones responde 400 en `moneda`
 * (nucleo-erp#1552) y se pinta bajo ese campo, tal cual.
 */
export const useUpdateBankAccount = (
  setFieldError?: (field: BankAccountFormField, message: string) => void,
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, ...values }: UpdateBankAccountPayload) =>
      updateBankAccount(id, values),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: BANK_ACCOUNTS_KEY_ROOT });
      // La moneda de la cuenta va embebida en los cobros y en su resumen (EC-746).
      void invalidateCobroBankAccountData(queryClient);
      // Cada pago también muestra la moneda y el alias de su cuenta (EC-904).
      void queryClient.invalidateQueries({ queryKey: ["pagos"] });
      // El resumen repite alias, número y saldo de la cuenta: si se quedara con
      // la copia anterior, el diálogo abierto mostraría datos ya editados.
      void queryClient.invalidateQueries({
        queryKey: ["bank-account-summary", variables.id],
      });
      toast.success("Cuenta bancaria actualizada correctamente");
    },
    onError: (error) => {
      toast.error(
        handleDrfWriteError(
          error,
          "Error al actualizar la cuenta bancaria",
          BANK_ACCOUNT_FORM_FIELDS,
          setFieldError,
        ),
      );
    },
  });
};
