"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { AxiosError } from "axios";
import { updatePedidoHeader } from "../services/actions";
import type { PedidoHeaderUpdate } from "../interfaces/pedido-update.interface";
import { extractPedidoHeaderErrorMessage } from "../utils/pedidoHeaderErrors";
import { pedidoDetailQueryKey } from "./usePedidoDetail";
import { pedidoTrazabilidadQueryKey } from "./usePedidoTrazabilidad";

const FALLBACK_ERROR = "No se pudo actualizar el pedido";

type UpdatePedidoHeaderVariables = {
  pedidoId: number;
  payload: PedidoHeaderUpdate;
};

/**
 * Edición en línea de la cabecera del detalle de pedido (clasificación, fecha
 * de confirmación). Espeja `useProgramarPedido`.
 *
 * NUNCA `setQueryData` con la respuesta: el PATCH devuelve el detalle SIN el
 * filtro contable del `GET`. Se invalida y se vuelve a leer, lo que además trae
 * `fecha_entrega_min`/`max`. Desde nucleo-erp#1273 el backend las fija el día
 * en que se asigna la `clasificacion`: solo cambiar la clasificación las mueve
 * (contando desde ese día); `fecha_confirmacion` ya no las toca.
 *
 * La mutación sigue PENDIENTE hasta que terminan las relecturas del detalle y
 * de la trazabilidad (`onSuccess` devuelve su promesa): así el control no se
 * re-habilita mostrando el valor viejo durante los segundos que tarda el GET.
 * Si una relectura falla, `invalidateQueries` no lanza (resuelve igual) y el
 * pendiente termina. El listado (`["orders"]`) se invalida sin esperar: no se
 * ve en esta pantalla.
 *
 * Una instancia por CAMPO: cada una lleva su propio `isPending`, así que editar
 * la clasificación y luego la fecha muestra ambos en vuelo por separado.
 */
export const useUpdatePedidoHeader = () => {
  const queryClient = useQueryClient();

  return useMutation<void, unknown, UpdatePedidoHeaderVariables>({
    mutationFn: ({ pedidoId, payload }) => updatePedidoHeader(pedidoId, payload),
    onSuccess: async (_, { pedidoId, payload }) => {
      toast.success(
        "clasificacion" in payload
          ? "Clasificación del pedido actualizada"
          : "Fecha de confirmación del pedido actualizada",
      );
      void queryClient.invalidateQueries({ queryKey: ["orders"] });
      // Ambas antes de soltar el pendiente: la fecha confirmada y la
      // clasificación mueven la fecha compromiso, los días restantes y el
      // semáforo de la trazabilidad (hoja de Avances). `refetchType: "all"`
      // porque la trazabilidad vive en la OTRA hoja: desmontada, la
      // invalidación por defecto solo la marcaría y el `await` no esperaría
      // nada; al volver a Avances se pintaría unos segundos el semáforo viejo.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: pedidoDetailQueryKey(pedidoId) }),
        queryClient.invalidateQueries({
          queryKey: pedidoTrazabilidadQueryKey(pedidoId),
          refetchType: "all",
        }),
      ]);
    },
    onError: (error) => {
      let message: string | undefined;
      if (error instanceof AxiosError) {
        message = extractPedidoHeaderErrorMessage(error.response?.data);
        // `get_object` acota por empresa: un pedido ajeno responde 404.
        if (error.response?.status === 404) {
          message = "El pedido no existe o no pertenece a tu empresa.";
        }
      }
      /* Sin `extractErrorMessage`: ante un cuerpo desconocido devolvería el
       * `message` de Axios ("Request failed with status code 403"), no un
       * texto en español. */
      toast.error(message ?? FALLBACK_ERROR);
    },
  });
};
