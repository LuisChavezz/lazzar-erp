import type { QueryClient } from "@tanstack/react-query";
import { SURTIDO_PEDIDOS_KEY } from "@/src/features/order-fulfillment/constants/surtidoPedidosTable";
import { invalidatePedidoProgress } from "@/src/features/orders/hooks/invalidatePedidoProgress";
import { PICKINGS_KEY } from "@/src/features/picking/constants/pickingsTable";
import { PACKINGS_KEY } from "../constants/packingsTable";
import { DEFAULT_PICKING_SELECTOR_KEY } from "../hooks/usePickingSelector";

/** `saved`: el backend confirmó el alta. `unconfirmed`: red o 5xx, pudo guardarla. */
export type PackingCreationOutcome = "saved" | "unconfirmed";

/**
 * El onboarding del asistente (lo pendiente por empacar). Todo queda viejo, pero
 * NUNCA se relee aquí el del surtido elegido, que sigue montado en el Paso 2: si
 * ya no le queda nada por empacar, el backend responde 400 y el Paso 2 cambia su
 * contenido por "ya no está disponible".
 *
 * - `saved`: se relee la búsqueda con que abre el Paso 1 (`pickings/selector/`
 *   sin texto) aunque no esté montada (`"all"`), para que al reabrir el
 *   asistente no ofrezca el surtido ya empacado. Las demás búsquedas en caché
 *   se releen al montarse.
 * - `unconfirmed`: no se relee nada; el Paso 2 conserva el aviso del envío
 *   pendiente (`PendingCreateNotice`, con «Reintentar envío», EC-1082) y las
 *   cajas capturadas. El selector se relee al volver al Paso 1.
 *
 * OJO con la llave: todo cuelga de `["packing-onboarding"]` (con guion),
 * también el selector (`PICKING_SELECTOR_KEY`); una que no coincida no lanza
 * ningún error, solo no invalida.
 */
const invalidatePackingOnboarding = (queryClient: QueryClient, outcome: PackingCreationOutcome) =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: ["packing-onboarding"], refetchType: "none" }),
    ...(outcome === "saved"
      ? [
          queryClient.invalidateQueries({
            queryKey: DEFAULT_PICKING_SELECTOR_KEY,
            exact: true,
            refetchType: "all",
          }),
        ]
      : []),
  ]);

/**
 * Todo lo que cambia al registrar un embarque. Lo usan el alta exitosa y la que
 * quedó SIN CONFIRMAR: el backend pudo guardarla, así que invalida lo mismo.
 * Solo cambia qué se relee del onboarding (`invalidatePackingOnboarding`).
 *
 * - El listado de embarques y sus KPIs, y el onboarding del asistente.
 * - Surtidos: el empaque de cada fila y el indicador "Por empacar".
 * - El catálogo de "Nuevo envío", que ya puede ofrecer el embarque nuevo.
 * - El avance del pedido y Pedidos de Almacén (EC-993).
 *
 * Empacar no mueve inventario: las existencias no se tocan.
 */
export const invalidateAfterPackingCreation = (
  queryClient: QueryClient,
  outcome: PackingCreationOutcome,
): Promise<void> =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: PACKINGS_KEY }),
    invalidatePackingOnboarding(queryClient, outcome),
    queryClient.invalidateQueries({ queryKey: PICKINGS_KEY }),
    queryClient.invalidateQueries({ queryKey: ["shipping-onboarding"] }),
    queryClient.invalidateQueries({ queryKey: SURTIDO_PEDIDOS_KEY }),
    invalidatePedidoProgress(queryClient),
  ]).then(() => undefined);
