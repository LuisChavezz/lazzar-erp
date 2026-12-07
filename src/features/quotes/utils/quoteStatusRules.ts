// ─── Reglas compartidas de estatus para cotizaciones ─────────────────────────

import { TIPO_PEDIDO } from "../../orders/constants/pedidoStatus";

// 4 (rechazada) se edita para corregir lo que pidió mesa de control. Guardar
// por `onboarding/` la devuelve a 1 (Borrador) en el backend, y desde 1 el
// reenvío ya no guarda comentario: es el contrato, no un fallo.
const EDITABLE_QUOTE_STATUSES = new Set([1, 3, 4]);
// 4 (rechazada) vuelve a revisión directamente, con un comentario opcional
// para mesa de control (ver `acceptsResendComment`).
const REVIEWABLE_QUOTE_STATUSES = new Set([1, 4]);
export const REJECTED_QUOTE_STATUS = 4;
/** 3 (Autorizada): mesa de control la autorizó y se creó su pedido. */
export const AUTHORIZED_QUOTE_STATUS = 3;
const CHANGES_REQUESTED_QUOTE_STATUSES = new Set([5]);
/** 2 (En revisión, "Por Autorizar" en la app): espera la decisión de mesa de control. */
export const PENDING_AUTHORIZATION_QUOTE_STATUS = 2;

export const canEditQuote = (status: number | null | undefined): boolean => {
  return typeof status === "number" && EDITABLE_QUOTE_STATUSES.has(status);
};

/**
 * ¿Esta cotización lleva productos de muestra? Se lee del `tipo_pedido`
 * PERSISTIDO, no re-escaneando los detalles: el alta lo deriva y lo guarda.
 */
export const isMuestraQuote = (
  tipoPedido: number | null | undefined
): boolean => tipoPedido === TIPO_PEDIDO.MUESTRA;

/**
 * ¿Esta cotización puede enviarse a revisión? Depende solo del estatus: las de
 * muestra van a revisión igual que las de venta. Vive aquí y no en el
 * componente para que ninguna regla de estatus se duplique fuera.
 */
export const isQuoteReviewableStatus = (
  status: number | null | undefined
): boolean => typeof status === "number" && REVIEWABLE_QUOTE_STATUSES.has(status);

/**
 * ¿El reenvío a revisión admite un comentario? Solo desde estatus 4: es el
 * único caso en que `enviar-revision/` lo guarda (desde 1 o 5 lo ignora), así
 * que solo ahí se ofrece el campo.
 */
export const acceptsResendComment = (status: number | null | undefined): boolean =>
  status === REJECTED_QUOTE_STATUS;

/**
 * ¿Se puede AUTORIZAR o RECHAZAR? Solo en 2 (pendiente de autorización): el
 * backend acepta `autorizar/` y `rechazar/` únicamente en ese estatus (400
 * `cotizacion` en cualquier otro). El 5 (cambios solicitados) NO entra: se
 * resuelve con aceptar/rechazar cambios (`canAcceptQuoteChanges`). Antes
 * esta regla aceptaba {2, 5} y Ventas ofrecía Autorizar/Rechazar sobre un 5
 * que el backend rechazaba (EC-752).
 */
export const canManageQuoteAuthorization = (
  status: number | null | undefined
): boolean => status === PENDING_AUTHORIZATION_QUOTE_STATUS;

export const canAcceptQuoteChanges = (
  status: number | null | undefined
): boolean => {
  return (
    typeof status === "number" && CHANGES_REQUESTED_QUOTE_STATUSES.has(status)
  );
};