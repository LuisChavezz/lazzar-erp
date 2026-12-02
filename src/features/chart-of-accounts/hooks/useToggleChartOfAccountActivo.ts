import { mutationOptions, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { drfActionErrorMessage } from "@/src/utils/drfWriteErrors";
import { restoreActivo, writeOptimisticActivo } from "@/src/utils/activoToggleCache";
import { setChartOfAccountActivo } from "../services/actions";
import { CHART_OF_ACCOUNTS_KEY_ROOT } from "./useChartOfAccounts";

interface ToggleChartOfAccountActivoPayload {
  id: number;
  activo: boolean;
}

/**
 * Clave de la mutación: el menú de cada fila lee de la `MutationCache` qué ids
 * tienen un cambio de `activo` en vuelo (ver `usePendingChartOfAccountIds`).
 */
export const toggleChartOfAccountActivoMutationKey = ["toggle-chart-of-account-activo"] as const;

/**
 * Activa o desactiva una cuenta contable (PATCH de `activo`).
 *
 * Ocupa el lugar que en otros catálogos tendría el hook de borrado: aquí el
 * `DELETE` del backend es FÍSICO y `cuenta_padre` es `PROTECT`, así que la
 * pantalla no lo expone y `activo` es el único control de ciclo de vida (ver
 * `setChartOfAccountActivo`).
 *
 * Optimista en TODAS las variantes bajo `["cuentas-contables"]`: el listado y
 * el selector de cuentas de la póliza (`writeOptimisticActivo`). Si falla,
 * devuelve solo esa fila. La cuenta no sale de ninguna vista: se marca y la
 * invalidación por la raíz reconcilia. El error muestra el motivo del backend
 * en un 400/403/409 (`drfActionErrorMessage`).
 */
export const toggleChartOfAccountActivoMutationOptions = (queryClient: QueryClient) =>
  mutationOptions({
    mutationKey: toggleChartOfAccountActivoMutationKey,
    mutationFn: ({ id, activo }: ToggleChartOfAccountActivoPayload) =>
      setChartOfAccountActivo(id, activo),
    onMutate: async ({ id, activo }) => ({
      snapshots: await writeOptimisticActivo(queryClient, CHART_OF_ACCOUNTS_KEY_ROOT, id, activo),
    }),
    onError: (error, variables, context) => {
      restoreActivo(queryClient, variables.id, context?.snapshots);
      console.error(error);
      toast.error(
        drfActionErrorMessage(
          error,
          variables.activo
            ? "Error al activar la cuenta contable"
            : "Error al desactivar la cuenta contable",
          "La cuenta contable ya no existe.",
        ),
      );
    },
    onSuccess: (_data, variables) => {
      toast.success(
        variables.activo
          ? "Cuenta contable activada correctamente"
          : "Cuenta contable desactivada correctamente",
      );
    },
    // Se devuelve la promesa para que la mutación siga "pending" hasta que el
    // refetch termine: así el listado nunca muestra un estado intermedio.
    onSettled: () => queryClient.invalidateQueries({ queryKey: CHART_OF_ACCOUNTS_KEY_ROOT }),
  });

export const useToggleChartOfAccountActivo = () => {
  const queryClient = useQueryClient();
  return useMutation(toggleChartOfAccountActivoMutationOptions(queryClient));
};
