import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supplierKpisQueryKey } from "./useSupplierKpis";
import { updateSupplier } from "../services/actions";
import { Supplier, SupplierUpdate } from "../interfaces/supplier.interface";
import { mergeCachedRecord, patchCachedRowById } from "@/src/utils/cachedRows";
import { SUPPLIERS_TABLE_KEY } from "../utils/suppliersTableQueries";
import { MAQUILEROS_KEY } from "./useMaquileros";
import { handleSupplierWriteError, type SetSupplierError } from "./supplierErrorMessages";
import toast from "react-hot-toast";

interface UpdateSupplierPayload {
  id: number;
  /** Solo los campos que cambiaron (los arma el formulario). */
  changes: SupplierUpdate;
}

export const useUpdateSupplier = (setError?: SetSupplierError) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, changes }: UpdateSupplierPayload) =>
      updateSupplier(id, changes),
    onSuccess: async (saved, { id }) => {
      // La respuesta tiene la forma de la fila y del detalle (mismo serializer):
      // se escribe antes de invalidar, para que reabrir el proveedor muestre lo
      // guardado aunque la relectura tarde o falle (EC-1165). Con el PATCH
      // parcial importa más: lo que cambió se decide contra esa copia.
      await patchCachedRowById<Supplier>(
        queryClient,
        [...SUPPLIERS_TABLE_KEY, "list"],
        id,
        (row) => ({ ...row, ...saved }),
      );
      await mergeCachedRecord(queryClient, [...SUPPLIERS_TABLE_KEY, id], id, { ...saved });
      queryClient.invalidateQueries({ queryKey: ["suppliers"] });
      queryClient.invalidateQueries({ queryKey: MAQUILEROS_KEY });
      // El drill-down de indicadores muestra nombres y enlaza solo proveedores activos.
      queryClient.invalidateQueries({ queryKey: supplierKpisQueryKey });
      toast.success("Proveedor actualizado correctamente");
    },
    onError: (error) => {
      toast.error(handleSupplierWriteError(error, "No se pudo actualizar el proveedor", setError));
    },
  });
};
