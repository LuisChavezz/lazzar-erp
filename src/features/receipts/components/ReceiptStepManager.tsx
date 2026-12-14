/**
 * ReceiptStepManager.tsx
 *
 * Orchestrator component for the 2-step goods receipt onboarding flow.
 *
 * Step 1 — Select an order to receive against. The user first chooses the
 *          order TYPE (Compra vs Producción) via a toggle inside Step 1, then
 *          picks an order from the corresponding list. The two lists are never
 *          merged.
 * Step 2 — Fill in the receipt form.
 *
 * Owns:
 *  - Current step state (via useReceiptStepper)
 *  - Active order-type toggle (persisted between steps)
 *  - Selected order candidate + its type (persisted between steps)
 *  - The filters of Step 1 (`?q=` and `?tipo_compra=`, EC-987/EC-996) and,
 *    with the selected order, the filters of the query its row came from:
 *    Step 2 reads THAT query (catalogs, and the refresh after a row-level
 *    400), which can differ from the search box while the user keeps typing.
 */

"use client";

import { useEffect, useState, type RefObject } from "react";
import { ArrowRight } from "lucide-react";
import { StepProgressBar } from "@/src/components/StepProgressBar";
import { Loader } from "@/src/components/Loader";
import { Button } from "@/src/components/Button";
import { useReceiptEntryReconciliation } from "../hooks/useReceiptEntryReconciliation";
import { useReceiptStepper, STEP_LABELS } from "../hooks/useReceiptStepper";
import { ReceiptOrderSelector } from "./ReceiptOrderSelector";
import { useServerSearchTerm } from "@/src/hooks/useServerSearchTerm";
import { CATALOG_SELECTOR_DEBOUNCE_MS } from "@/src/utils/catalogSelectorQuery";
import type { TipoCompra } from "@/src/features/purchase-orders/constants/purchaseOrderTipoCompra";
import ReceiptForm from "./ReceiptForm";
import { PendingCreateNotice } from "@/src/components/PendingCreateNotice";
import type { ReceiptPendingCreate, ReceiptRetryTarget } from "../hooks/useCreateReceipt";
import { RECEIPT_PENDING_NOTE_ID } from "../constants/receiptPendingCreate";
import type {
  ReceiptOnboardingParams,
  ReceiptOrderCandidate,
  ReceiptOrderType,
} from "../interfaces/receipt-onboarding.interface";

interface ReceiptStepManagerProps {
  /** Called when the full flow completes (form submitted successfully). */
  onClose?: () => void;
  /** Avisa cada cambio de la orden elegida (el diálogo ajusta su subtítulo). */
  onSelectionChange?: (candidate: ReceiptOrderCandidate | null) => void;
  /**
   * Encuadre RFID con que se abre (`?encuadre=`, desde su aviso de aceptado,
   * EC-985): su orden se carga sola y el paso 2 abre con el encuadre ligado.
   * Si no se puede (ya ligado, cancelado, orden sin pendiente…), el paso 1 lo
   * dice y sigue el flujo normal.
   */
  entryReconciliationId?: number | null;
  /**
   * La recepción pendiente (`useReceiptPendingCreate`): vive en la vista, así
   * que cerrar y volver a abrir el diálogo no la borra.
   */
  pendingCreate: ReceiptPendingCreate;
  /**
   * Donde el formulario montado se registra para el rechazo de "Reintentar
   * envío" (`useReceiptPendingCreate`, EC-1098).
   */
  retryTargetRef?: RefObject<ReceiptRetryTarget | null>;
}

export function ReceiptStepManager({
  onClose,
  onSelectionChange,
  entryReconciliationId = null,
  pendingCreate,
  retryTargetRef,
}: ReceiptStepManagerProps) {
  const [orderType, setOrderType] = useState<ReceiptOrderType>("compra");
  const [selection, setSelection] = useState<{
    candidate: ReceiptOrderCandidate;
    /** Filtros de la consulta de la que salió la fila. */
    params: ReceiptOnboardingParams;
  } | null>(null);
  const selectedOrder = selection?.candidate ?? null;
  const [search, setSearch] = useState("");
  const [purchaseType, setPurchaseType] = useState<TipoCompra | null>(null);
  const { term, isDebouncing } = useServerSearchTerm(search, CATALOG_SELECTOR_DEBOUNCE_MS);
  const setSelectedOrder = (
    candidate: ReceiptOrderCandidate | null,
    params: ReceiptOnboardingParams | null,
  ) => {
    setSelection(candidate && params ? { candidate, params } : null);
    onSelectionChange?.(candidate);
  };

  const canAdvance = selectedOrder !== null;
  const { currentStep, steps, goNext, goBack, reset, goToForm } =
    useReceiptStepper(canAdvance);

  // ── Encuadre RFID de entrada (EC-985) ─────────────────────────────────
  // `0` = sin encuadre. Se suelta al volver al paso 1: elegir otra orden (o
  // la misma) es el flujo normal, con su propia oferta de encuadres.
  const [entryId, setEntryId] = useState(entryReconciliationId ?? 0);
  const entry = useReceiptEntryReconciliation(entryId);
  const [appliedEntryId, setAppliedEntryId] = useState(0);
  // La orden del encuadre entra como si el usuario la hubiera elegido (ajuste
  // en render, no en un efecto: `react-hooks/set-state-in-effect`).
  if (entry.status === "ready" && appliedEntryId !== entryId) {
    setAppliedEntryId(entryId);
    setSelection({ candidate: entry.candidate, params: entry.params });
    setOrderType(entry.candidate.type === "compra" ? "compra" : "produccion");
    goToForm();
  }
  // El subtítulo del diálogo vive en el padre: se le avisa después del render,
  // con la orden ya guardada en el estado (misma identidad entre renders).
  const appliedEntryCandidate = appliedEntryId > 0 ? (selection?.candidate ?? null) : null;
  useEffect(() => {
    if (appliedEntryCandidate) onSelectionChange?.(appliedEntryCandidate);
  }, [appliedEntryCandidate, onSelectionChange]);
  const entryReconciliation =
    entry.status === "ready" && appliedEntryId === entryId ? entry.reconciliation : null;
  const dropEntry = () => {
    setEntryId(0);
    setAppliedEntryId(0);
  };

  const handleBack = () => {
    dropEntry();
    goBack();
  };

  const handleFormSuccess = () => {
    dropEntry();
    reset();
    setSelectedOrder(null, null);
    setOrderType("compra");
    onClose?.();
  };

  // La OC, OP o SM elegida dejó de ser recibible (`isReceiptSourceRejection`,
  // EC-912/EC-1032): vuelve al paso 1 sin selección, con la lista ya
  // refrescada y el toast del backend a la vista. Se queda en la pestaña del
  // origen.
  const handleSourceRejected = () => {
    dropEntry();
    reset();
    setSelectedOrder(null, null);
  };

  // Tras un 400 por renglón el formulario relee el onboarding (EC-919): sigue
  // con el candidato fresco (mismo formulario, misma captura) o, si la orden ya
  // no está, vuelve al paso 1.
  const handleCandidateRefreshed = (candidate: ReceiptOrderCandidate | null) => {
    if (candidate && selection) {
      setSelectedOrder(candidate, selection.params);
      return;
    }
    dropEntry();
    reset();
    setSelectedOrder(null, null);
  };

  return (
    <div className="w-full space-y-6">
      {/* Step progress bar */}
      <StepProgressBar
        steps={steps}
        currentStep={currentStep}
        labels={STEP_LABELS}
      />

      {/*
        Con una recepción sin respuesta no se registra otra: el aviso y
        "Reintentar envío" salen en los dos pasos.
      */}
      {pendingCreate.isBlocked && (
        <PendingCreateNotice
          id={RECEIPT_PENDING_NOTE_ID}
          documento="recepción"
          isRetrying={pendingCreate.isRetrying}
          lastAttempt={pendingCreate.lastAttempt}
          hint={pendingCreate.hint}
          onRetry={() => void pendingCreate.retry()}
        />
      )}

      {/* Step content */}
      <div className="space-y-6">
        {currentStep === "select-po" && entry.status === "failed" && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 px-3 py-2"
          >
            <p className="text-xs font-medium text-amber-800 dark:text-amber-300">{entry.message}</p>
            {/* Solo si falló la carga del encuadre por red, timeout, 5xx, 408 o 429. */}
            {entry.retry && (
              <Button
                variant="secondary"
                onClick={entry.retry.run}
                disabled={entry.retry.isRetrying}
                className="px-3! py-1.5! text-xs!"
              >
                Reintentar
              </Button>
            )}
          </div>
        )}

        {currentStep === "select-po" && entry.status === "loading" && (
          <Loader title="Cargando el encuadre RFID y su orden..." className="py-16" />
        )}

        {currentStep === "select-po" && entry.status !== "loading" && (
          <ReceiptOrderSelector
            orderType={orderType}
            onOrderTypeChange={setOrderType}
            selected={selectedOrder}
            onSelect={setSelectedOrder}
            purchaseType={purchaseType}
            onPurchaseTypeChange={setPurchaseType}
            search={search}
            onSearchChange={setSearch}
            isDebouncing={isDebouncing}
            params={{ q: term, tipoCompra: purchaseType }}
          />
        )}

        {currentStep === "fill-form" && selection && (
          <div className="space-y-4">
            {/* Back link */}
            <button
              type="button"
              onClick={handleBack}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-400 transition-colors cursor-pointer bg-transparent border-none p-0"
            >
              <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6"/></svg>
              Regresar a: {STEP_LABELS["select-po"]}
            </button>

            <ReceiptForm
              onSuccess={handleFormSuccess}
              pendingCreate={pendingCreate}
              retryTargetRef={retryTargetRef}
              onSourceRejected={handleSourceRejected}
              onCandidateRefreshed={handleCandidateRefreshed}
              candidate={selection.candidate}
              onboardingParams={selection.params}
              entryReconciliation={entryReconciliation}
            />
          </div>
        )}
      </div>

      {/* Action bar — only visible on Step 1 */}
      {currentStep === "select-po" && (
        <div className="flex items-center justify-end border-t border-slate-200 dark:border-white/10 pt-4">
          <button
            type="button"
            disabled={!canAdvance}
            onClick={goNext}
            className={`inline-flex items-center gap-2 rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-sky-500/30 transition-all ${
              canAdvance
                ? "cursor-pointer hover:bg-sky-700 active:scale-[0.97]"
                : "cursor-not-allowed opacity-60"
            }`}
            aria-disabled={!canAdvance}
          >
            Siguiente: {STEP_LABELS["fill-form"]}
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
