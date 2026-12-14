/**
 * ¿Confirmar `rowId` en el selector cambia el pedido del Paso 1 de Surtido?
 * Volver a confirmar el que ya está elegido no cambia nada: no se reinicia el
 * origen ni se recalcula el destino, para no pisar lo que el usuario eligió a
 * mano (el recálculo quedaría pendiente hasta la siguiente relectura del
 * detalle y se dispararía por sorpresa).
 */
export const isNewPedidoSelection = (rowId: number, selectedPedidoId: number): boolean =>
  rowId !== selectedPedidoId;

interface PedidoDetalleWaitParams {
  /** El pedido elegido es elegible (`resolveOnboardingPedidoSelection`). */
  selectionOk: boolean;
  /** Ya llegó el detalle de ese pedido. */
  hasDetalle: boolean;
  /** El backend rechazó el detalle (400/403). */
  rejected: boolean;
  /** El detalle nunca cargó y falló (red, 5xx): se ofrece reintentar, no se espera. */
  isInitialError: boolean;
}

/**
 * ¿Se está esperando el detalle del pedido elegido (`?pedido=&vista=detalle`)?
 * No mientras haya un rechazo o un fallo inicial: entonces se muestra el error,
 * nunca "Cargando…" a la vez.
 */
export const isWaitingForPedidoDetalle = ({
  selectionOk,
  hasDetalle,
  rejected,
  isInitialError,
}: PedidoDetalleWaitParams): boolean => selectionOk && !hasDetalle && !rejected && !isInitialError;
