import { useQueryClient } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import { getEmployee } from "../services/actions";
import { Employee } from "../interfaces/employee.interface";

/**
 * Detalle de un empleado. Mismo patrón que `useCustomer`: pinta de inmediato
 * con la fila del listado en caché como `placeholderData` y SIEMPRE pide el
 * detalle. Con `initialData` la fila contaba como respuesta real del detalle
 * y, con el `staleTime` de 15 min, la página no lo volvía a pedir. Entrar por
 * URL directa no tiene caché y simplemente carga.
 *
 * Usar la fila es válido aquí porque `list` y `retrieve` comparten
 * `EmpleadoSerializer` (`fields = '__all__'`), así que la fila del listado ES
 * el detalle completo.
 *
 * No expone el `isError` crudo (ver `useGuardedQuery`): un refetch fallido con
 * el empleado cargado conserva la ficha y avisa por toast. Un `404` es
 * definitivo (`isNotFound`): el empleado no existe o no es de la empresa.
 */
export const useEmployee = (employeeId: string) => {
  const queryClient = useQueryClient();
  const numericId = Number(employeeId);

  const { data, isLoading, isPlaceholderData, isInitialError, isDefinitiveError, error } =
    useGuardedQuery<Employee>(
      {
        queryKey: ["employees", numericId],
        queryFn: () => getEmployee(numericId),
        enabled: Number.isFinite(numericId) && numericId > 0,
        placeholderData: () =>
          queryClient
            .getQueryData<Employee[]>(["employees"])
            ?.find((item) => item.id === numericId),
      },
      {
        toastId: "employee-detail-refetch-error",
        errorMessage: "No se pudo actualizar el empleado. Mostrando datos anteriores.",
        isDefinitiveError: isNotFoundError,
      },
    );

  return {
    data,
    isLoading,
    isPlaceholderData,
    isNotFound: isDefinitiveError,
    isInitialError,
    error,
  };
};
