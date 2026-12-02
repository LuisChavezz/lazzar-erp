import { mutationOptions, useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { drfActionErrorMessage } from "@/src/utils/drfWriteErrors";
import { restoreActivo, writeOptimisticActivo } from "@/src/utils/activoToggleCache";
import { setCostCenterActivo } from "../services/actions";
import { COST_CENTERS_KEY_ROOT } from "./useCostCenters";

interface ToggleCostCenterActivoPayload {
  id: number;
  activo: boolean;
}

/**
 * Clave de la mutación: el menú de cada fila lee de la `MutationCache` qué ids
 * tienen un cambio de `activo` en vuelo (ver `usePendingCostCenterIds`).
 */
export const toggleCostCenterActivoMutationKey = ["toggle-cost-center-activo"] as const;

/**
 * Da de baja o reactiva un centro de costo (PATCH de `activo`).
 *
 * Ocupa el lugar que en otros catálogos tendría el hook de borrado: aquí el
 * `DELETE` del backend ES esta misma baja lógica, así que la pantalla no lo
 * expone y este PATCH cubre las dos direcciones (ver `setCostCenterActivo`).
 *
 * Optimista en TODAS las variantes bajo `["centros-costo"]`: el listado y los
 * selectores de la póliza (`writeOptimisticActivo`). Si falla, devuelve solo
 * esa fila. El centro no sale de ninguna vista: se marca y la invalidación por
 * la raíz reconcilia.
 *
 * REACTIVAR puede fallar con un 400 legítimo: el código solo es único entre los
 * ACTIVOS, así que mientras este centro estuvo de baja otro pudo tomar el suyo
 * (`{"codigo": ["Ya existe un centro de costo con este código en la empresa."]}`).
 * Ese mensaje es la única pista de qué hacer y aquí no hay formulario donde
 * pintarlo, así que va VERBATIM en el toast (`drfActionErrorMessage` muestra el
 * motivo del backend en un 400/403/409; red y 5xx caen al texto en español).
 */
export const toggleCostCenterActivoMutationOptions = (queryClient: QueryClient) =>
  mutationOptions({
    mutationKey: toggleCostCenterActivoMutationKey,
    mutationFn: ({ id, activo }: ToggleCostCenterActivoPayload) => setCostCenterActivo(id, activo),
    onMutate: async ({ id, activo }) => ({
      snapshots: await writeOptimisticActivo(queryClient, COST_CENTERS_KEY_ROOT, id, activo),
    }),
    onError: (error, variables, context) => {
      restoreActivo(queryClient, variables.id, context?.snapshots);
      console.error(error);
      toast.error(
        drfActionErrorMessage(
          error,
          variables.activo
            ? "Error al reactivar el centro de costo"
            : "Error al dar de baja el centro de costo",
          "El centro de costo ya no existe.",
        ),
      );
    },
    onSuccess: (_data, variables) => {
      toast.success(
        variables.activo
          ? "Centro de costo reactivado correctamente"
          : "Centro de costo dado de baja correctamente",
      );
    },
    // Se devuelve la promesa para que la mutación siga "pending" hasta que el
    // refetch termine: así el listado nunca muestra un estado intermedio.
    onSettled: () => queryClient.invalidateQueries({ queryKey: COST_CENTERS_KEY_ROOT }),
  });

export const useToggleCostCenterActivo = () => {
  const queryClient = useQueryClient();
  return useMutation(toggleCostCenterActivoMutationOptions(queryClient));
};
