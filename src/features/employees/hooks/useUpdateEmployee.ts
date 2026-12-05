import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { AxiosError } from "axios";
import { updateEmployee } from "../services/actions";
import { invalidateEmployeeNameCaches } from "../utils/invalidateEmployeeNameCaches";
import { EmployeePayload } from "../interfaces/employee.interface";
import { EmployeeServerErrorField } from "../schemas/employee.schema";
import { firstNestedFieldMessage } from "@/src/utils/firstDrfMessage";

// En edición la empresa viaja tal cual la trae el registro: no debe
// reasignarse por el workspace activo del usuario.
interface UpdateEmployeePayload extends EmployeePayload {
  id: number;
}

type SetEmployeeError = (
  field: EmployeeServerErrorField,
  error: { type?: string; message?: string }
) => void;

export const useUpdateEmployee = (setError?: SetEmployeeError) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, ...values }: UpdateEmployeePayload) => updateEmployee(id, values),
    onSuccess: (updated) => {
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      queryClient.setQueryData(["employees", updated.id], updated);
      // Su nombre viaja en las respuestas de las listas de RH (EC-1036).
      invalidateEmployeeNameCaches(queryClient);
      toast.success("Empleado actualizado correctamente");
    },
    onError: (error) => {
      if (error instanceof AxiosError && setError) {
        const statusCode = error.response?.status;
        const data = error.response?.data;

        if (statusCode === 400 && data) {
          const validationErrors = data as Record<string, string[]>;

          Object.keys(validationErrors).forEach((key) => {
            const fieldKey = key as EmployeeServerErrorField;
            const errorMessage = firstNestedFieldMessage(validationErrors[key]);

            if (errorMessage) {
              setError(fieldKey, {
                type: "server",
                message: errorMessage,
              });
            }
          });
        }
      }
      // Cadena fija a propósito, no `extractErrorMessage`: el error habitual
      // aquí es un 400 de DRF con errores POR CAMPO (ya mapeados arriba), sin
      // clave `error` de primer nivel. `extractErrorMessage` cae entonces en
      // `error.message` de Axios y mostraría "Request failed with status code
      // 400" en lugar de este texto.
      toast.error("Error al actualizar el empleado");
    },
  });
};
