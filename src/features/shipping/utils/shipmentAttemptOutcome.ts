import type { ShipmentOnboardingLine } from "../interfaces/shipping-onboarding.interface";

/**
 * ¿Se registró un envío cuya respuesta no llegó (timeout, sin respuesta o 5xx)?
 * El alta no lleva `Idempotency-Key` (nucleo-erp#1850), así que se decide
 * releyendo el onboarding del embarque (EC-1087):
 *
 * - `lines === null`: el embarque ya no es candidato (400 `packing`). Pasa si
 *   salió completo, pero también si se retuvo o canceló el pedido o se perdió
 *   el acceso: NO se puede confirmar (`unconfirmed`). `GET
 *   /wms/despachos/?packing=` sí filtra desde nucleo-erp#1910, pero aquí no
 *   se usa: un embarque puede tener varios envíos, así que un despacho de ese
 *   embarque no prueba que se registró ESTE intento.
 * - Alguna línea enviada ya está `ya_despachado`: se registró. El despacho es
 *   atómico (todas sus líneas o ninguna), y se mira `ya_despachado` y no
 *   `disponible_para_despacho`, que también es `false` cuando el pedido deja de
 *   ser despachable.
 * - Si no: sigue pendiente; no se registró, al menos por ahora.
 */
export type ShipmentAttemptOutcome = "registered" | "pending" | "unconfirmed";

export const shipmentAttemptOutcome = (
  lines: readonly Pick<ShipmentOnboardingLine, "packing_detalle" | "ya_despachado">[] | null,
  sentLineIds: readonly number[],
): ShipmentAttemptOutcome => {
  if (lines === null) return "unconfirmed";
  const despachadas = new Set(lines.filter((line) => line.ya_despachado).map((line) => line.packing_detalle));
  return sentLineIds.some((id) => despachadas.has(id)) ? "registered" : "pending";
};

/** Toast con el resultado de la comprobación, nombrando el embarque. */
export const shipmentAttemptToast = (outcome: ShipmentAttemptOutcome, folio: string): string => {
  switch (outcome) {
    case "registered":
      return `El envío de ${folio} sí quedó registrado: la respuesta del servidor no llegó, pero sus líneas ya salieron.`;
    case "pending":
      return `El envío de ${folio} no se registró: la respuesta no llegó y sus líneas siguen pendientes.`;
    case "unconfirmed":
      return `No se pudo confirmar el envío de ${folio}: el embarque ya no está disponible para enviar (pudo enviarse, retenerse o cancelarse). Revisa el listado de envíos.`;
  }
};

/**
 * ¿El resultado de una comprobación ya no es del formulario? Lo es solo si
 * sigue montado, el intento comprobado sigue siendo el último y el embarque
 * elegido es el mismo. Si no, se descarta para el formulario (sin `onSuccess`
 * ni estado) y solo se avisa con un toast (EC-1087).
 */
export const isStaleShipmentAttempt = ({
  isMounted,
  attempt,
  currentAttemptId,
  selectedPackingId,
}: {
  isMounted: boolean;
  attempt: { id: number; packing: number };
  currentAttemptId: number | undefined;
  selectedPackingId: number | null;
}): boolean => !isMounted || currentAttemptId !== attempt.id || selectedPackingId !== attempt.packing;
