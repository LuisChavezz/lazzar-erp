import type { OnboardingPedidoSelectorRow } from "@/src/features/orders/interfaces/onboarding-pedido-selector.interface";
import type { WorkOrderProgramado } from "./work-order-programado.interface";

/**
 * Fila de `produccion/orden-bordado|orden-reflejante|orden-corte-manga/onboarding/pedidos/`
 * (EC-1096): la del `onboarding/` sin `detalles`. Los tres endpoints la emiten
 * con el mismo helper, de ahí que el tipo viva aquí.
 *
 * `programado` es `null` solo en una fila pedida por `ids` que ya no tiene
 * programación al destino; sin `ids` todas la traen. `disponible_programado`
 * es `programado.disponible`.
 */
export interface WorkOrderPedidoSelectorRow extends OnboardingPedidoSelectorRow {
  programado: WorkOrderProgramado;
  disponible_programado: number | null;
}
