import { partialMatchKey, type QueryClient } from "@tanstack/react-query";
import { PEDIDO_PROGRAMAR_QUERY_KEY } from "@/src/constants/stockQueryKeys";
import { SURTIDO_PEDIDOS_KEY } from "@/src/features/order-fulfillment/constants/surtidoPedidosTable";
import { invalidatePedidoProgress } from "@/src/features/orders/hooks/invalidatePedidoProgress";
import { PICKINGS_KEY } from "@/src/features/picking/constants/pickingsTable";
import { invalidateStockQueries } from "@/src/features/stock/utils/invalidateStockQueries";
import { SHIPMENTS_KEY } from "../constants/shipmentQueryKeys";

/**
 * Todo lo que cambia al registrar un envío.
 *
 * - El listado de envíos con sus filtros, y el onboarding del alta (las líneas
 *   enviadas ya no se ofrecen).
 * - Surtidos: el empaque pasa de EMPACADO a ENVIADO. Los embarques NO: el alta
 *   no los modifica y su lista, detalle y KPIs no dicen si ya salieron.
 * - El avance y los documentos del pedido, y la etapa DESPACHADO en Pedidos de
 *   Almacén (EC-993).
 * - Existencias y movimientos: el envío crea la SALIDA de sus prendas.
 *   "Programar pedido" ya lo invalida `invalidatePedidoProgress`: se excluye
 *   para no pedirlo dos veces.
 */
export const invalidateAfterShipmentCreation = (queryClient: QueryClient): Promise<void> =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: SHIPMENTS_KEY }),
    queryClient.invalidateQueries({ queryKey: ["shipping-onboarding"] }),
    queryClient.invalidateQueries({ queryKey: PICKINGS_KEY }),
    queryClient.invalidateQueries({ queryKey: SURTIDO_PEDIDOS_KEY }),
    invalidatePedidoProgress(queryClient),
    invalidateStockQueries(queryClient, {
      exclude: (query) => partialMatchKey(query.queryKey, PEDIDO_PROGRAMAR_QUERY_KEY),
    }),
  ]).then(() => undefined);
