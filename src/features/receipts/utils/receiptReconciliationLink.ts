import { isAxiosError } from "axios";
import { firstNonBlankDrfMessage } from "@/src/utils/firstDrfMessage";
import type {
  RfidReconciliationBase,
  RfidReconciliationTipoOrigen,
} from "@/src/features/rfid-reconciliations/interfaces/rfid-reconciliation.interface";
import type {
  ReceiptOnboardingParams,
  ReceiptOnboardingSearch,
  ReceiptOrderCandidate,
} from "../interfaces/receipt-onboarding.interface";

// ── Encuadre RFID ligado a la recepción (EC-985, nucleo-erp#1441) ──────────────
// `POST recepciones/onboarding/` acepta `recepcion.encuadre_rfid`: un encuadre
// ACEPTADO, sin recepción, de la misma OC u OP y del mismo almacén (el backend
// lo valida desde nucleo-erp#1598). Las cantidades no se comparan: el front fija
// el almacén al del encuadre mientras está ligado y no toca las cantidades.

/**
 * Parámetro de `/wms/receipts` que abre Nueva Recepción con ese encuadre ligado
 * (lo arma `receiptWithReconciliationHref`, en las constantes de encuadres).
 */
export const RECEIPT_RECONCILIATION_PARAM = "encuadre";

/** La orden y el almacén en que se buscan encuadres por ligar. */
export interface ReconciliationOfferTarget {
  tipo: RfidReconciliationTipoOrigen;
  ordenId: number;
  almacen: number;
}

/**
 * Dónde buscar encuadres para esta recepción: solo una OC o una OP recibida
 * directamente, con almacén elegido. Una SM nunca (ni la de una OP: el
 * encuadre se levanta sobre la orden, no sobre lo que regresa de maquila, y la
 * de OB/OR ni siquiera lo manda, nucleo-erp#1599). `null` = no se ofrece.
 */
export const reconciliationOfferTarget = (
  candidate: ReceiptOrderCandidate,
  almacen: number,
): ReconciliationOfferTarget | null => {
  if (almacen <= 0) return null;
  if (candidate.type === "compra") return { tipo: "OC", ordenId: candidate.order.id, almacen };
  if (candidate.type === "produccion" && candidate.salidaMaquila === null) {
    return { tipo: "OP", ordenId: candidate.order.id, almacen };
  }
  return null;
};

/** ¿La recepción de este candidato puede llevar encuadre (OC u OP directa)? */
export const candidateAcceptsReconciliation = (candidate: ReceiptOrderCandidate): boolean =>
  reconciliationOfferTarget(candidate, 1) !== null;

/** Tope de la búsqueda: más de un puñado de encuadres aceptados por orden y almacén no es realista. */
export const RECONCILIATION_OFFER_LIMIT = 50;

/** Filtros del listado de encuadres para la oferta: aceptados, sin recepción, de esa orden y almacén. */
export const reconciliationOfferQueryParams = ({ tipo, ordenId, almacen }: ReconciliationOfferTarget) => ({
  estatus: "ACEPTADO",
  [tipo === "OC" ? "orden_compra" : "op"]: ordenId,
  almacen,
  sin_recepcion: "true",
  ordering: "-fecha_aceptacion,-id",
  limit: RECONCILIATION_OFFER_LIMIT,
});

/**
 * Qué eligió el usuario en el bloque del encuadre:
 * - `undefined`: nada todavía; si hay exactamente UN encuadre, va ligado.
 * - un id: ese encuadre (si sigue entre los ofrecidos).
 * - `null`: lo quitó; recibe sin encuadre.
 */
export type ReconciliationChoice = number | null | undefined;

/** El encuadre que viaja en la recepción según lo elegido y lo ofrecido. */
export const resolveLinkedReconciliation = <T extends { id: number }>(
  choice: ReconciliationChoice,
  offers: readonly T[],
): T | null => {
  if (choice === null) return null;
  if (choice === undefined) return offers.length === 1 ? offers[0] : null;
  return offers.find((offer) => offer.id === choice) ?? null;
};

/**
 * Mensaje del `400 {"encuadre_rfid": [...]}` del alta: no existe o es de otra
 * empresa, no está ACEPTADO, ya está ligado a otra recepción, es de otra
 * orden, es de otro almacén (nucleo-erp#1598) o se mandó con una SM de OB/OR
 * (nucleo-erp#1599). `null` si el error es otro.
 */
export const reconciliationLinkRejection = (error: unknown): string | null => {
  if (!isAxiosError(error) || error.response?.status !== 400) return null;
  const data: unknown = error.response.data;
  if (!data || typeof data !== "object" || Array.isArray(data) || !("encuadre_rfid" in data)) return null;
  return (
    firstNonBlankDrfMessage((data as Record<string, unknown>).encuadre_rfid) ??
    "El encuadre ya no se puede ligar a esta recepción."
  );
};

/** La orden de un encuadre, para pedir solo esa al onboarding (`?orden_compra_id=` / `?orden_produccion_id=`). */
export const reconciliationOnboardingParams = (
  reconciliation: Pick<RfidReconciliationBase, "tipo_origen" | "orden_compra" | "op">,
): ReceiptOnboardingParams | null => {
  if (reconciliation.tipo_origen === "OC" && reconciliation.orden_compra) {
    return { q: "", tipoCompra: null, ordenCompraId: reconciliation.orden_compra };
  }
  if (reconciliation.tipo_origen === "OP" && reconciliation.op) {
    return { q: "", tipoCompra: null, ordenProduccionId: reconciliation.op };
  }
  return null;
};

/** La orden del encuadre entre las recibibles; `null` si ya no tiene nada por recibir. */
export const reconciliationCandidate = (
  reconciliation: Pick<RfidReconciliationBase, "tipo_origen" | "orden_compra" | "op">,
  busqueda: ReceiptOnboardingSearch,
): ReceiptOrderCandidate | null => {
  if (reconciliation.tipo_origen === "OC") {
    const order = busqueda.ordenes_compra.find((o) => o.id === reconciliation.orden_compra);
    return order ? { type: "compra", order } : null;
  }
  const order = busqueda.ordenes_produccion.find((o) => o.id === reconciliation.op);
  return order ? { type: "produccion", order, salidaMaquila: null } : null;
};

/**
 * Por qué un encuadre que llegó por la URL no se puede ligar; `null` si sí
 * (ACEPTADO y sin recepción). El backend vuelve a validarlo al registrar.
 */
export const reconciliationEntryProblem = (
  reconciliation: Pick<RfidReconciliationBase, "estatus" | "recepcion" | "recepcion_folio">,
): string | null => {
  if (reconciliation.recepcion !== null) {
    const folio = reconciliation.recepcion_folio?.trim();
    return folio ? `ya está ligado a la recepción ${folio}` : "ya está ligado a otra recepción";
  }
  if (reconciliation.estatus === "PENDIENTE") return "todavía no está aceptado";
  if (reconciliation.estatus === "CANCELADO") return "está cancelado";
  return null;
};
