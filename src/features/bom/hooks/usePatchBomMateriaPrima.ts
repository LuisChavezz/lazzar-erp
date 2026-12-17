import { useMutation, useQueryClient } from "@tanstack/react-query";
import { patchBomMateriaPrima } from "../services/actions";
import type { BomDetalle } from "../interfaces/bom.interface";
import toast from "react-hot-toast";
import { toastDrfError } from "@/src/utils/toastDrfError";
import { invalidatePreOrderSync } from "@/src/features/pre-orders/hooks/invalidatePreOrderSync";

/**
 * Actualiza (reemplaza) los renglones de materia prima de una lista de
 * materiales existente. Invalida la query `["bom"]` para refrescar cualquier
 * vista de BOM cacheada (la key de `useBom` es `["bom", productoVarianteId]`,
 * que coincide por prefijo). Si la BOM es de muestra, el backend además
 * sincroniza la pre-orden de su pedido (`invalidatePreOrderSync`).
 */
export const usePatchBomMateriaPrima = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      bom_id,
      materia_prima_detalle,
    }: {
      bom_id: number;
      materia_prima_detalle: BomDetalle[];
    }) => patchBomMateriaPrima(bom_id, materia_prima_detalle),

    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["bom"] });
      // `tiene_bom` del selector de variantes (alta de OP) depende de las
      // listas de materiales: sin esto, la variante seguiría como "Sin BOM"
      // hasta que venciera la caché.
      queryClient.invalidateQueries({ queryKey: ["product-variants"] });
      // BOM de muestra: el backend recalcula la pre-orden de su pedido.
      void invalidatePreOrderSync(queryClient);
      toast.success("Lista de materiales actualizada correctamente");
    },

    onError: (error) => toastDrfError(error, "Error al actualizar la lista de materiales"),
  });
};
