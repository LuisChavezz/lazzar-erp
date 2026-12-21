import { useMutation, useQueryClient } from "@tanstack/react-query";
import { updateWarehouse } from "../services/actions";
import { WarehousePatch } from "../interfaces/warehouse.interface";
import toast from "react-hot-toast";
import { handleDrfWriteError } from "@/src/utils/drfWriteErrors";
import { WAREHOUSE_FORM_FIELDS, type WarehouseFormField } from "../schemas/warehouse.schema";

interface UpdateWarehousePayload {
  id_almacen: number;
  /** Solo los campos que cambiaron (los arma el formulario). */
  changes: WarehousePatch;
}

export const useUpdateWarehouse = (
  setFieldError?: (field: WarehouseFormField, message: string) => void
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id_almacen, changes }: UpdateWarehousePayload) =>
      updateWarehouse(id_almacen, changes),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["warehouses"] });
      toast.success("Almacén actualizado correctamente");
    },
    onError: (error) => {
      toast.error(
        handleDrfWriteError(
          error,
          "Error al actualizar el almacén",
          WAREHOUSE_FORM_FIELDS,
          setFieldError
        )
      );
    },
  });
};
