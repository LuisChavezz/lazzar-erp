import { mutationOptions, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { drfActionErrorMessage } from "@/src/utils/drfWriteErrors";
import { restoreActivo, writeOptimisticActivo } from "@/src/utils/activoToggleCache";
import { setBankActivo } from "../services/actions";
import { BANKS_KEY_ROOT } from "./useBanks";

interface ToggleBankActivoPayload {
  id: number;
  activo: boolean;
}

/**
 * Clave de la mutación: el menú de cada fila lee de la `MutationCache` qué ids
 * tienen un cambio de `activo` en vuelo (ver `usePendingBankIds`).
 */
export const toggleBankActivoMutationKey = ["toggle-bank-activo"] as const;

/**
 * Activa o desactiva un banco (PATCH de `activo`).
 *
 * Ocupa el lugar que en otros catálogos tiene el hook de borrado: aquí el
 * `DELETE` del backend es FÍSICO, así que la pantalla no lo expone y `activo`
 * es el único control de ciclo de vida (ver `setBankActivo`).
 *
 * Optimista en TODAS las variantes bajo `["banks"]` (listado y selector,
 * `writeOptimisticActivo`); si falla, devuelve solo esa fila. La fila no sale
 * del listado: sigue visible con estatus Inactivo. El error muestra el motivo
 * del backend en un 400/403/409 (`drfActionErrorMessage`).
 */
export const toggleBankActivoMutationOptions = (queryClient: QueryClient) =>
  mutationOptions({
    mutationKey: toggleBankActivoMutationKey,
    mutationFn: ({ id, activo }: ToggleBankActivoPayload) => setBankActivo(id, activo),
    onMutate: async ({ id, activo }) => ({
      snapshots: await writeOptimisticActivo(queryClient, BANKS_KEY_ROOT, id, activo),
    }),
    onError: (error, variables, context) => {
      restoreActivo(queryClient, variables.id, context?.snapshots);
      console.error(error);
      toast.error(
        drfActionErrorMessage(
          error,
          variables.activo ? "Error al activar el banco" : "Error al desactivar el banco",
          "El banco ya no existe.",
        ),
      );
    },
    onSuccess: (_data, variables) => {
      toast.success(
        variables.activo ? "Banco activado correctamente" : "Banco desactivado correctamente",
      );
    },
    // Se devuelve la promesa para que la mutación siga "pending" hasta que el
    // refetch termine: así el listado nunca muestra un estado intermedio.
    onSettled: () => queryClient.invalidateQueries({ queryKey: BANKS_KEY_ROOT }),
  });

export const useToggleBankActivo = () => {
  const queryClient = useQueryClient();
  return useMutation(toggleBankActivoMutationOptions(queryClient));
};
