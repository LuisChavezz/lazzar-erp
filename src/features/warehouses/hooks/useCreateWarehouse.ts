import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createWarehouse } from "../services/actions";
import toast from "react-hot-toast";
import { handleDrfWriteError } from "@/src/utils/drfWriteErrors";
import { WAREHOUSE_FORM_FIELDS, type WarehouseFormField } from "../schemas/warehouse.schema";

export const useCreateWarehouse = (
  setFieldError?: (field: WarehouseFormField, message: string) => void
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: createWarehouse,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["warehouses"] });
      toast.success("Almacén registrado correctamente");
    },
    onError: (error) => {
      toast.error(
        handleDrfWriteError(
          error,
          "Error al registrar el almacén",
          WAREHOUSE_FORM_FIELDS,
          setFieldError
        )
      );
    },
  });
};
