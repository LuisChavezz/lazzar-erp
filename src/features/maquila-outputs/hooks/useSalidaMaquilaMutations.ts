import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { createSalidaMaquila } from "../services/actions";
import { salidaMaquilaFolio } from "../constants/salidaMaquilaOrigen";
import { embroideryOrderDetailQueryKey } from "@/src/features/embroidery/hooks/useEmbroideryOrderDetail";
import type { CreateSalidaMaquilaBody, SalidaMaquilaOrigen } from "../interfaces/salida-maquila.interface";

/** Todas las listas de SM (prefijo). */
const useRefresh = () => {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ["salidas-maquila"] });
};

/** Alta desde una orden. Llave por orden: candado contra el doble envío. */
export const useCreateSalidaMaquila = (origen: SalidaMaquilaOrigen, ordenId: number) => {
  const refresh = useRefresh();
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: ["salida-maquila-crear", origen, ordenId],
    mutationFn: (body: CreateSalidaMaquilaBody) => createSalidaMaquila(body),
    onSuccess: (sm) => {
      toast.success(`Salida a maquila ${salidaMaquilaFolio(sm)} generada.`);
      // nucleo-erp#1603: la SM de una O.B. fija su `proveedor`; se relee el detalle.
      if (origen === "OB") {
        void queryClient.invalidateQueries({ queryKey: embroideryOrderDetailQueryKey(ordenId) });
      }
      return refresh();
    },
  });
};
