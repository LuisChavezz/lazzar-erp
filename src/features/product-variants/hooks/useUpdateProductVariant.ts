import { useMutation, useQueryClient } from "@tanstack/react-query";
import { updateProductVariant } from "../services/actions";
import { ProductVariant, ProductVariantPatch } from "../interfaces/product-variant.interface";
import toast from "react-hot-toast";
import { patchCachedRowById } from "@/src/utils/cachedRows";
import { PRODUCT_VARIANTS_TABLE_KEY } from "@/src/features/products/utils/catalogTableQueries";
import {
  productVariantErrorToast,
  setProductVariantFieldErrors,
  type SetProductVariantError,
} from "./setProductVariantFieldErrors";

interface UpdateProductVariantPayload {
  id: number;
  /** Solo los campos que cambiaron (los arma el formulario). */
  changes: ProductVariantPatch;
}

export const useUpdateProductVariant = (
  setError?: SetProductVariantError
) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, changes }: UpdateProductVariantPayload) =>
      updateProductVariant(id, changes),
    onSuccess: async (saved, { id }) => {
      // La respuesta tiene la forma de la fila (mismo serializer): se escribe en
      // las tablas antes de invalidar, para que reabrir la variante muestre lo
      // guardado aunque la lista tarde o falle (EC-1165). Los selectores guardan
      // otra forma y no se tocan.
      await patchCachedRowById<ProductVariant>(
        queryClient,
        PRODUCT_VARIANTS_TABLE_KEY,
        id,
        (row) => ({ ...row, ...saved })
      );
      queryClient.invalidateQueries({ queryKey: ["product-variants"] });
      toast.success("Variante actualizada correctamente");
    },
    onError: (error) => {
      setProductVariantFieldErrors(error, setError);
      toast.error(productVariantErrorToast(error, "Error al actualizar la variante"));
    },
  });
};
