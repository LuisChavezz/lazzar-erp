import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { firstDrfFieldMessage } from "@/src/utils/firstDrfFieldMessage";
import { readDrfLineErrors } from "@/src/utils/drfLineErrors";
import { createResurtido } from "../services/actions";
import type { CreateResurtidoBody } from "../interfaces/pre-order.interface";
import { PRE_ORDERS_KEY } from "../constants/preOrdersQueryKeys";

/**
 * Alta de una pre-orden de resurtido. POST no idempotente: la `mutationKey`
 * fija es el candado contra el doble envío. Los `avisos` (p. ej. ya hay un
 * resurtido abierto del mismo producto y sucursal) no bloquean: se muestran.
 */
export const useCreateResurtido = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: ["pre-order-crear-resurtido"],
    mutationFn: (body: CreateResurtidoBody) => createResurtido(body),
    onSuccess: (res) => {
      toast.success("Pre-orden generada. Producción ya la puede revisar.");
      res.avisos?.forEach((aviso) => toast(aviso, { icon: "⚠️", duration: 6000 }));
      return queryClient.invalidateQueries({ queryKey: PRE_ORDERS_KEY });
    },
    onError: (error) => {
      // Errores por renglón (`lineas`): el diálogo marca las prendas; el toast lo dice.
      const data = (error as { response?: { data?: { lineas?: unknown } } })?.response?.data;
      if (readDrfLineErrors(data?.lineas).lines.length > 0) {
        toast.error("Revisa las prendas marcadas.");
        return;
      }
      toast.error(
        firstDrfFieldMessage(error) ??
          extractErrorMessage(error, "No se pudo generar la pre-orden."),
      );
    },
  });
};
