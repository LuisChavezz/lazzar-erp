import { useMutation, useQueryClient } from "@tanstack/react-query";
import { updateProduct } from "../services/actions";
import { ProductFormValues } from "../schemas/product.schema";
import type { Product, ProductPatch } from "../interfaces/product.interface";
import toast from "react-hot-toast";
import { patchCachedRowById } from "@/src/utils/cachedRows";
import { AxiosError } from "axios";
import { firstNestedFieldMessage } from "@/src/utils/firstDrfMessage";

interface UpdateProductPayload {
  id: number;
  /** Solo los campos que cambiaron (los arma el formulario). */
  changes: ProductPatch;
}

type SetProductError = (
  field: keyof ProductFormValues,
  error: { type?: string; message?: string }
) => void;

export const useUpdateProduct = (setError?: SetProductError) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, changes }: UpdateProductPayload) => updateProduct(id, changes),
    onSuccess: async (saved, { id }) => {
      // La respuesta tiene la forma de la fila (mismo serializer): se escribe en
      // las tablas (de cualquier tipo) antes de invalidar, para que reabrir el
      // producto muestre lo guardado aunque la lista tarde o falle (EC-1165).
      // Los selectores guardan otra forma y no se tocan.
      await patchCachedRowById<Product>(queryClient, ["products", "table"], id, (row) => ({
        ...row,
        ...saved,
      }));
      queryClient.invalidateQueries({ queryKey: ["products"] });
      toast.success("Producto actualizado correctamente");
    },
    onError: (error) => {
      if (error instanceof AxiosError && setError) {
        const statusCode = error.response?.status;
        const data = error.response?.data;

        if (statusCode === 400 && data) {
          const validationErrors = data as Record<string, string[]>;

          Object.keys(validationErrors).forEach((key) => {
            const fieldKey = key as keyof ProductFormValues;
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
      toast.error("Error al actualizar el producto");
    },
  });
};
