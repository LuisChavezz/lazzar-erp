import { AxiosError } from "axios";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { deleteEmployee } from "../services/actions";
import { invalidateEmployeeNameCaches } from "../utils/invalidateEmployeeNameCaches";
import toast from "react-hot-toast";
import { firstDrfFieldMessage } from "@/src/utils/firstDrfFieldMessage";
import { Employee } from "../interfaces/employee.interface";

/**
 * Clave de la mutación: el menú de cada fila lee de la `MutationCache` qué ids
 * tienen una acción en vuelo (ver `usePendingEmployeeIds`).
 */
export const deactivateEmployeeMutationKey = ["deactivate-employee"] as const;

export const useDeleteEmployee = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: deactivateEmployeeMutationKey,
    mutationFn: deleteEmployee,
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ["employees"] });
      const previousEmployees = queryClient.getQueryData<Employee[]>(["employees"]);

      // El DELETE es una baja lógica: el registro NO sale del listado, pasa a
      // `activo: false`. Por eso el optimista marca la fila como inactiva en
      // lugar de filtrarla — filtrarla la hacía desaparecer para volver a
      // aparecer en cuanto el refetch la devolvía.
      if (previousEmployees) {
        queryClient.setQueryData<Employee[]>(["employees"], (old) =>
          old
            ? old.map((employee) =>
                employee.id === id ? { ...employee, activo: false } : employee
              )
            : []
        );
      }

      return { previousEmployees };
    },
    onError: (err, id, context) => {
      if (context?.previousEmployees) {
        queryClient.setQueryData(["employees"], context.previousEmployees);
      }
      console.error(err);
      // Solo un 400 trae un motivo que mostrar; un 5xx o un fallo de red cae
      // al texto en español (ver `useToggleCostCenterActivo`).
      const drfMessage =
        err instanceof AxiosError && err.response?.status === 400
          ? firstDrfFieldMessage(err)
          : undefined;
      toast.error(
        drfMessage ?? "No se pudo desactivar el empleado. Intenta de nuevo.",
      );
    },
    // Se devuelve la promesa para que la mutación siga "pending" hasta que el
    // refetch termine: así el listado nunca muestra un estado intermedio.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["employees"] }),
    onSuccess: () => {
      // Las listas de RH marcan " (inactivo)" con el `empleado_activo` de su
      // propia respuesta (EC-1036): se refrescan aparte del listado.
      invalidateEmployeeNameCaches(queryClient);
      toast.success("Empleado desactivado correctamente");
    },
  });
};
