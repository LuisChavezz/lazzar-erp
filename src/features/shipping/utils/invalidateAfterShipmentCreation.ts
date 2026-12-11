import { partialMatchKey, type QueryClient } from "@tanstack/react-query";
import { PEDIDO_PROGRAMAR_QUERY_KEY } from "@/src/constants/stockQueryKeys";
import { SURTIDO_PEDIDOS_KEY } from "@/src/features/order-fulfillment/constants/surtidoPedidosTable";
import { invalidatePedidoProgress } from "@/src/features/orders/hooks/invalidatePedidoProgress";
import { PICKINGS_KEY } from "@/src/features/picking/constants/pickingsTable";
import { invalidateStockQueries } from "@/src/features/stock/utils/invalidateStockQueries";
import { SHIPMENTS_KEY } from "../constants/shipmentQueryKeys";
import { DEFAULT_PACKING_SELECTOR_KEY } from "../hooks/usePackingSelector";

/**
 * Todo lo que cambia al registrar un envío.
 *
 * - El listado de envíos con sus filtros, y el onboarding del alta (las líneas
 *   enviadas ya no se ofrecen). El onboarding queda viejo SIN releerse: el del
 *   embarque recién enviado sigue montado y, sin nada por enviar, el backend lo
 *   rechaza con 400 `packing` (EC-1087). Se relee solo la búsqueda con que abre
 *   el selector (`DEFAULT_PACKING_SELECTOR_KEY`), aunque no esté montada, para
 *   que al reabrir no ofrezca el embarque ya enviado; las demás se releen al
 *   montarse. Mismo criterio que
 *   `invalidateAfterPackingCreation`.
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
    queryClient.invalidateQueries({ queryKey: ["shipping-onboarding"], refetchType: "none" }),
    queryClient.invalidateQueries({
      queryKey: DEFAULT_PACKING_SELECTOR_KEY,
      exact: true,
      refetchType: "all",
    }),
    queryClient.invalidateQueries({ queryKey: PICKINGS_KEY }),
    queryClient.invalidateQueries({ queryKey: SURTIDO_PEDIDOS_KEY }),
    invalidatePedidoProgress(queryClient),
    invalidateStockQueries(queryClient, {
      exclude: (query) => partialMatchKey(query.queryKey, PEDIDO_PROGRAMAR_QUERY_KEY),
    }),
  ]).then(() => undefined);
