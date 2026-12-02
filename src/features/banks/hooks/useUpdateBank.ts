import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { handleDrfWriteError } from "@/src/utils/drfWriteErrors";
import { updateBank } from "../services/actions";
import { BancoCreate } from "../interfaces/bank.interface";
import { BANK_FORM_FIELDS, type BankFormField } from "../schemas/bank.schema";
import { BANK_ACCOUNTS_KEY_ROOT } from "@/src/features/bank-accounts/hooks/useBankAccounts";
import { BANKS_KEY_ROOT } from "./useBanks";

interface UpdateBankPayload extends BancoCreate {
  id: number;
}

/**
 * Edición de un banco (PATCH). Mismo manejo de errores que `useCreateBank`.
 *
 * Cada cuenta bancaria trae el nombre de su banco embebido (`banco_nombre`):
 * se invalidan también las cuentas (listado y los selectores de Cobros, Pagos y
 * Conciliaciones) para que un banco renombrado no siga con el nombre viejo. El
 * alta no lo necesita (un banco nuevo no tiene cuentas) ni activar/desactivar
 * (las cuentas no traen el estatus del banco).
 */
export const useUpdateBank = (setFieldError?: (field: BankFormField, message: string) => void) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, ...values }: UpdateBankPayload) => updateBank(id, values),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: BANKS_KEY_ROOT });
      void queryClient.invalidateQueries({ queryKey: BANK_ACCOUNTS_KEY_ROOT });
      toast.success("Banco actualizado correctamente");
    },
    onError: (error) => {
      toast.error(
        handleDrfWriteError(error, "Error al actualizar el banco", BANK_FORM_FIELDS, setFieldError),
      );
    },
  });
};
