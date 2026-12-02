import { mutationOptions, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { drfActionErrorMessage } from "@/src/utils/drfWriteErrors";
import { restoreActivo, writeOptimisticActivo } from "@/src/utils/activoToggleCache";
import { invalidateCobroBankAccountData } from "@/src/features/collections/hooks/cobroQueryCache";
import { setBankAccountActivo } from "../services/actions";
import { BANK_ACCOUNTS_KEY_ROOT } from "./useBankAccounts";

interface ToggleBankAccountActivoPayload {
  id: number;
  activo: boolean;
}

/**
 * Clave de la mutación: el menú de cada fila lee de la `MutationCache` qué ids
 * tienen un cambio de `activo` en vuelo (ver `usePendingBankAccountIds`).
 */
export const toggleBankAccountActivoMutationKey = ["toggle-bank-account-activo"] as const;

/**
 * Activa o desactiva una cuenta bancaria (PATCH de `activo`).
 *
 * Ocupa el lugar que en otros catálogos tiene el hook de borrado: aquí el
 * `DELETE` del backend es FÍSICO, así que la pantalla no lo expone y `activo` es
 * el único control de ciclo de vida (ver `setBankAccountActivo`).
 *
 * Optimista en TODAS las variantes bajo `["bank-accounts"]`: el listado y el
 * selector que leen Cobros, Pagos y Conciliaciones (`writeOptimisticActivo`).
 * Si falla, devuelve solo esa fila. La cuenta no sale de ninguna vista: se
 * marca y la invalidación reconcilia. El error muestra el motivo del backend en
 * un 400/403/409 (`drfActionErrorMessage`).
 */
export const toggleBankAccountActivoMutationOptions = (queryClient: QueryClient) =>
  mutationOptions({
    mutationKey: toggleBankAccountActivoMutationKey,
    mutationFn: ({ id, activo }: ToggleBankAccountActivoPayload) =>
      setBankAccountActivo(id, activo),
    onMutate: async ({ id, activo }) => ({
      snapshots: await writeOptimisticActivo(queryClient, BANK_ACCOUNTS_KEY_ROOT, id, activo),
    }),
    onError: (error, variables, context) => {
      restoreActivo(queryClient, variables.id, context?.snapshots);
      console.error(error);
      toast.error(
        drfActionErrorMessage(
          error,
          variables.activo
            ? "Error al activar la cuenta bancaria"
            : "Error al desactivar la cuenta bancaria",
          "La cuenta bancaria ya no existe.",
        ),
      );
    },
    onSuccess: (_data, variables) => {
      toast.success(
        variables.activo
          ? "Cuenta bancaria activada correctamente"
          : "Cuenta bancaria desactivada correctamente",
      );
    },
    // Se devuelve la promesa para que la mutación siga "pending" hasta que el
    // refetch termine. `cuenta_bancaria_activo` va embebido en cada cobro
    // (EC-746): un borrador sobre la cuenta desactivada deja de ofrecerse para
    // aplicar sin esperar al staleTime.
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: BANK_ACCOUNTS_KEY_ROOT }),
        invalidateCobroBankAccountData(queryClient),
      ]),
  });

export const useToggleBankAccountActivo = () => {
  const queryClient = useQueryClient();
  return useMutation(toggleBankAccountActivoMutationOptions(queryClient));
};
