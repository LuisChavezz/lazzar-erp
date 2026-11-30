import type { QueryClient } from "@tanstack/react-query";
import { SURTIDO_PEDIDOS_KEY } from "@/src/features/order-fulfillment/constants/surtidoPedidosTable";
import { invalidatePedidoProgress } from "@/src/features/orders/hooks/invalidatePedidoProgress";
import { PICKINGS_KEY } from "@/src/features/picking/constants/pickingsTable";
import { PACKINGS_KEY } from "../constants/packingsTable";

/**
 * Todo lo que cambia al registrar un embarque. Lo usan el alta exitosa y la que
 * quedó SIN CONFIRMAR (red o 5xx): el backend pudo guardarla, así que hay que
 * releer lo mismo.
 *
 * - El listado de embarques y sus KPIs, y el onboarding del asistente (lo
 *   pendiente por empacar). OJO con la llave: es `["packing-onboarding", id]`
 *   (con guion); una que no coincida no lanza ningún error, solo no invalida.
 * - Surtidos: el empaque de cada fila y el indicador "Por empacar".
 * - El catálogo de "Nuevo envío", que ya puede ofrecer el embarque nuevo.
 * - El avance del pedido y Pedidos de Almacén (EC-993).
 *
 * Empacar no mueve inventario: las existencias no se tocan.
 */
export const invalidateAfterPackingCreation = (queryClient: QueryClient): Promise<void> =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: PACKINGS_KEY }),
    queryClient.invalidateQueries({ queryKey: ["packing-onboarding"] }),
    queryClient.invalidateQueries({ queryKey: PICKINGS_KEY }),
    queryClient.invalidateQueries({ queryKey: ["shipping-onboarding"] }),
    queryClient.invalidateQueries({ queryKey: SURTIDO_PEDIDOS_KEY }),
    invalidatePedidoProgress(queryClient),
  ]).then(() => undefined);
