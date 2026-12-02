import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { handleDrfWriteError } from "@/src/utils/drfWriteErrors";
import { createBank } from "../services/actions";
import { BANK_FORM_FIELDS, type BankFormField } from "../schemas/bank.schema";
import { BANKS_KEY_ROOT } from "./useBanks";

/**
 * Alta de un banco. Un 400 pinta cada mensaje bajo su campo y el toast lleva el
 * del backend que no tiene campo (p. ej. `empresa`); un 403, su motivo
 * (`handleDrfWriteError`). Invalida por la raíz: listado y selector.
 */
export const useCreateBank = (setFieldError?: (field: BankFormField, message: string) => void) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createBank,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: BANKS_KEY_ROOT });
      toast.success("Banco registrado correctamente");
    },
    onError: (error) => {
      toast.error(
        handleDrfWriteError(error, "Error al registrar el banco", BANK_FORM_FIELDS, setFieldError),
      );
    },
  });
};
