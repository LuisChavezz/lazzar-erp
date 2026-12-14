import { useRfidReconciliationDetail } from "@/src/features/rfid-reconciliations/hooks/useRfidReconciliationDetail";
import { rfidReconciliationLabel } from "@/src/features/rfid-reconciliations/constants/rfidReconciliations";
import type { RfidReconciliationBase } from "@/src/features/rfid-reconciliations/interfaces/rfid-reconciliation.interface";
import {
  isRetryableRfidReconciliationLoadError,
  rfidReconciliationLoadErrorMessage,
} from "@/src/features/rfid-reconciliations/utils/rfidReconciliationLoadError";
import { useReceiptOnboardingOrder } from "./useReceiptOnboardingData";
import {
  reconciliationCandidate,
  reconciliationEntryProblem,
  reconciliationOnboardingParams,
} from "../utils/receiptReconciliationLink";
import type {
  ReceiptOnboardingParams,
  ReceiptOrderCandidate,
} from "../interfaces/receipt-onboarding.interface";

/** "Encuadre #12 · OC-00045" → "encuadre #12 · OC-00045", para media oración. */
const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

export type ReceiptEntryReconciliation =
  /** Sin encuadre de entrada: flujo normal. */
  | { status: "none" }
  | { status: "loading" }
  /**
   * No se puede recibir con él: el paso 1 lo dice y sigue el flujo normal.
   * `retry` solo si falló la carga del encuadre por un error reintentable
   * (`isRetryableRfidReconciliationLoadError`, EC-1099).
   */
  | { status: "failed"; message: string; retry?: { run: () => void; isRetrying: boolean } }
  | {
      status: "ready";
      reconciliation: RfidReconciliationBase;
      candidate: ReceiptOrderCandidate;
      params: ReceiptOnboardingParams;
    };

/**
 * Nueva Recepción abierta desde el aviso de encuadre aceptado (EC-985,
 * `?encuadre=<id>`): lee el encuadre, comprueba que se pueda ligar (ACEPTADO y
 * sin recepción) y pide SOLO su orden al onboarding. `ready` trae la orden ya
 * armada para el paso 2. `id` 0 = sin encuadre de entrada.
 */
export const useReceiptEntryReconciliation = (id: number): ReceiptEntryReconciliation => {
  const detail = useRfidReconciliationDetail(id);
  const reconciliation = detail.data ?? null;
  const problem = reconciliation ? reconciliationEntryProblem(reconciliation) : null;
  const params = reconciliation && !problem ? reconciliationOnboardingParams(reconciliation) : null;
  const onboarding = useReceiptOnboardingOrder(params);

  if (id <= 0) return { status: "none" };
  const label = reconciliation ? rfidReconciliationLabel(reconciliation) : `Encuadre #${id}`;
  if (detail.isNotFound) {
    return { status: "failed", message: `No se encontró el ${lowerFirst(label)}: elige la orden para recibir sin él.` };
  }
  if (detail.isInitialError) {
    // El mismo mensaje y el mismo criterio de reintento que el detalle del encuadre.
    const message = `${rfidReconciliationLoadErrorMessage(detail.error, id)} O elige la orden para recibir sin él.`;
    if (!isRetryableRfidReconciliationLoadError(detail.error)) return { status: "failed", message };
    return {
      status: "failed",
      message,
      retry: { run: () => void detail.refetch(), isRetrying: detail.isFetching },
    };
  }
  if (!reconciliation) return { status: "loading" };
  if (problem) return { status: "failed", message: `El ${lowerFirst(label)} ${problem}: elige la orden para recibir sin él.` };
  if (!params) return { status: "failed", message: `El ${lowerFirst(label)} no tiene orden: elige la orden para recibir sin él.` };
  if (onboarding.isInitialError) {
    return { status: "failed", message: `No se pudo cargar la orden del ${lowerFirst(label)}. Elige la orden para recibir.` };
  }
  if (!onboarding.data) return { status: "loading" };
  const candidate = reconciliationCandidate(reconciliation, onboarding.data.busqueda);
  if (!candidate) {
    return {
      status: "failed",
      message: `La orden del ${lowerFirst(label)} ya no tiene piezas por recibir.`,
    };
  }
  return { status: "ready", reconciliation, candidate, params };
};
