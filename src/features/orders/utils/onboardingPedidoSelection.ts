import type { OnboardingPedidoSelectorRow } from "../interfaces/onboarding-pedido-selector.interface";

/**
 * Estado del pedido elegido en el Paso 1 de un onboarding:
 *
 * - `none`: no hay pedido elegido.
 * - `loading`: hay un id pero todavía no se sabe nada de él (al "Regresar"
 *   del Paso 2, antes de que responda `ids`).
 * - `ok`: elegible.
 * - `ineligible`: `ids` lo devolvió con `elegible: false` (cubierto, retenido,
 *   sin programar o cancelado).
 * - `missing`: `ids` respondió sin él (fuera de alcance o dado de baja).
 */
export type OnboardingPedidoSelectionStatus = "none" | "loading" | "ok" | "ineligible" | "missing";

interface ResolveParams<TRow extends OnboardingPedidoSelectorRow> {
  pedidoId: number;
  /** Respuesta de `ids` (`useById`). */
  itemsById: ReadonlyMap<number, TRow>;
  /** `ids` ya respondió (aunque sea sin el pedido). */
  isResolved: boolean;
  /** Lo que el usuario acaba de confirmar en el diálogo, mientras `ids` responde. */
  confirmed: TRow | null;
}

/**
 * Qué se sabe del pedido elegido. Manda la respuesta de `ids` (fresca, con
 * `elegible` de hoy); mientras no llega, sirve la fila que el usuario confirmó
 * en el diálogo (el backend solo ofrece elegibles). Nunca decide con el saldo.
 */
export function resolveOnboardingPedidoSelection<TRow extends OnboardingPedidoSelectorRow>({
  pedidoId,
  itemsById,
  isResolved,
  confirmed,
}: ResolveParams<TRow>): { row: TRow | null; status: OnboardingPedidoSelectionStatus } {
  if (pedidoId <= 0) return { row: null, status: "none" };
  const fromIds = itemsById.get(pedidoId);
  if (fromIds) return { row: fromIds, status: fromIds.elegible ? "ok" : "ineligible" };
  if (isResolved) return { row: null, status: "missing" };
  if (confirmed?.id === pedidoId) {
    return { row: confirmed, status: confirmed.elegible ? "ok" : "ineligible" };
  }
  return { row: null, status: "loading" };
}

/** Mensaje del campo "Pedido" para un pedido elegido que ya no sirve; `null` si sirve. */
export function onboardingPedidoSelectionError(
  status: OnboardingPedidoSelectionStatus,
  ineligibleReason: string,
): string | null {
  if (status === "ineligible") return ineligibleReason;
  if (status === "missing") return "Este pedido ya no está disponible. Elige otro.";
  return null;
}
