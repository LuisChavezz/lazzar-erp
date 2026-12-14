"use client";

import { useCallback, useState } from "react";
import { StepProgressBar } from "@/src/components/StepProgressBar";
import type { PurchaseOrderEncabezados } from "../interfaces/purchase-order-onboarding.interface";
import {
  PURCHASE_ORDER_WIZARD_STEPS as STEPS,
  PURCHASE_ORDER_WIZARD_STEP_LABELS as STEP_LABELS,
  type PurchaseOrderWizardStep as OnboardingStep,
} from "../constants/purchaseOrderWizardSteps";
import { usePurchaseOrderOnboardingData } from "../hooks/usePurchaseOrderOnboardingData";
import { usePurchaseOrderLines } from "../hooks/usePurchaseOrderLines";
import { PurchaseOrderOnboardingStep1 } from "./PurchaseOrderOnboardingStep1";
import { PURCHASE_ORDER_PENDING_NOTE_ID, PurchaseOrderOnboardingStep2 } from "./PurchaseOrderOnboardingStep2";
import { PendingCreateNotice } from "@/src/components/PendingCreateNotice";
import { newIdempotencyKey } from "@/src/utils/idempotencyKey";
import {
  distributePurchaseOrderRetryFailure,
  type PurchaseOrderPendingCreate,
} from "../hooks/usePostPurchaseOrder";
import type { PurchaseOrderLineError } from "../utils/purchaseOrderCreate";
import type { PurchaseOrderHeaderFieldErrors } from "../utils/purchaseOrderHeaderErrors";
import { usePedidoSelectionMemory } from "../hooks/usePedidoSelectionMemory";
import { useRememberedWarehouse } from "@/src/features/warehouses/hooks/useRememberedWarehouse";

interface PurchaseOrderOnboardingStepManagerProps {
  /** Called when the onboarding flow should close (e.g. after Step 2 succeeds). */
  onClose?: () => void;
  /**
   * El alta pendiente (`usePurchaseOrderPendingCreate`): vive en la vista, así
   * que cerrar y volver a abrir el diálogo no la borra.
   */
  pendingCreate: PurchaseOrderPendingCreate;
}

/**
 * PurchaseOrderOnboardingStepManager
 *
 * Orchestrator for the purchase order onboarding wizard.
 * Manages current step, preserves Step 1's captured encabezados,
 * and passes shared onboarding data to child steps.
 */
export function PurchaseOrderOnboardingStepManager({
  onClose,
  pendingCreate,
}: PurchaseOrderOnboardingStepManagerProps) {
  const [currentStep, setCurrentStep] = useState<OnboardingStep>(STEPS[0]);
  const [step1Data, setStep1Data] =
    useState<PurchaseOrderEncabezados | null>(null);
  // Errores por campo con los que el backend rechazó el encabezado: el Step 1
  // los muestra bajo su campo al volver a él.
  const [headerErrors, setHeaderErrors] = useState<PurchaseOrderHeaderFieldErrors>({});
  // Id de esta captura: el rechazo de un reenvío solo se reparte aquí si lo
  // mandó este mismo asistente (no otro, cerrado y reabierto) (EC-1098).
  const [formId] = useState(newIdempotencyKey);
  // Renglones que el backend rechazó en el último envío: el Step 2 los lista.
  const [lineErrors, setLineErrors] = useState<PurchaseOrderLineError[]>([]);

  const { onboardingData } = usePurchaseOrderOnboardingData();

  // Renglones del Step 2. Viven aquí para que el Step 1 sepa si hay alguno y
  // pueda descartarlos al cambiar el tipo de compra (MP↔PT compran distinto:
  // por producto o por SKU). `linesResets` cuenta esos descartes y, como `key`
  // del Step 2, lo remonta para que no conserve la búsqueda ni la vista "solo
  // seleccionados" de los renglones descartados.
  const lines = usePurchaseOrderLines();
  const [linesResets, setLinesResets] = useState(0);
  // Folio y cliente de los pedidos marcados en el Step 1: aquí y no en el
  // campo, que se desmonta al pasar al Step 2.
  const pedidoSelection = usePedidoSelectionMemory();
  const handleClearLines = () => {
    lines.clear();
    setLinesResets((n) => n + 1);
  };

  /** Called by Step 1 after form validation. Stores the captured encabezados and advances. */
  const handleStep1Success = useCallback(
    (data: PurchaseOrderEncabezados) => {
      setStep1Data(data);
      setHeaderErrors({});
      setCurrentStep("step-2");
    },
    [],
  );

  // Último almacén de recepción usado en una OC, por sucursal (EC-1069).
  const rememberedWarehouse = useRememberedWarehouse("purchase-order", null);

  /**
   * Called by Step 2 after a successful POST — the wizard's final step. La OC
   * ya se creó: su almacén queda como el de la próxima OC de esa sucursal.
   */
  const handleStep2Success = () => {
    if (step1Data) {
      rememberedWarehouse.remember(
        step1Data.orden_compra.almacen,
        step1Data.orden_compra.sucursal,
      );
    }
    onClose?.();
  };

  /** El POST del alta se rechazó por campos del encabezado: se corrigen en el Step 1. */
  const handleHeaderFieldErrors = (errors: PurchaseOrderHeaderFieldErrors) => {
    setHeaderErrors(errors);
    setCurrentStep("step-1");
  };

  /**
   * "Reintentar envío" desde el aviso: un rechazo definitivo (un `400`) se
   * reparte en el encabezado y los renglones, como en el alta, solo si el envío
   * salió de esta captura; si no, queda el toast del `onFailed` del hook. Si la OC quedó
   * creada, su almacén se recuerda como tras el alta (si el encabezado sigue a
   * la mano: al reabrir el diálogo ya no está).
   */
  const retryPendingCreate = () =>
    void pendingCreate
      .retry({
        onFailed: (error, meta) =>
          distributePurchaseOrderRetryFailure(formId, error, meta, {
            onHeaderFieldErrors: handleHeaderFieldErrors,
            onLineErrors: setLineErrors,
          }),
      })
      .then((outcome) => {
        if (outcome === "created" && step1Data) {
          rememberedWarehouse.remember(step1Data.orden_compra.almacen, step1Data.orden_compra.sucursal);
        }
      });

  return (
    <div className="w-full space-y-4">
      <StepProgressBar
        steps={STEPS}
        currentStep={currentStep}
        labels={STEP_LABELS}
      />
      {/*
        Con un alta sin respuesta no se crea otra OC: el aviso y "Reintentar
        envío" salen en los dos pasos (al reabrir el diálogo, el asistente
        arranca en el Step 1).
      */}
      {pendingCreate.isBlocked && (
        <PendingCreateNotice
          id={PURCHASE_ORDER_PENDING_NOTE_ID}
          documento="orden de compra"
          isRetrying={pendingCreate.isRetrying}
          lastAttempt={pendingCreate.lastAttempt}
          hint={pendingCreate.hint}
          onRetry={retryPendingCreate}
        />
      )}
      {/* Step content */}
      <div>
        {currentStep === "step-1" && (
          <PurchaseOrderOnboardingStep1
            initialValues={step1Data ?? undefined}
            initialServerErrors={headerErrors}
            lineCount={lines.count}
            // Con precio = los que pasan la validación del precio (`priceErrors`).
            pricedLineCount={lines.count - Object.keys(lines.priceErrors).length}
            onClearLines={handleClearLines}
            pedidoSelection={pedidoSelection}
            onSuccess={handleStep1Success}
          />
        )}
        {/*
          Una vez creado, el Step 2 se queda MONTADO y solo se oculta al volver
          al Step 1. Si se desmontara, su estado local (búsqueda, vista "solo
          seleccionados") se perdería en silencio: "Volver" existe justamente
          para no perder lo capturado, y reelegir decenas de productos en un
          catálogo de miles es mucho más caro que recapturar el encabezado.
          Solo se remonta (`key`) cuando el Step 1 descarta los renglones al
          cambiar el tipo de compra; con un alta pendiente "Volver" está
          deshabilitado.
        */}
        {step1Data !== null && (
          <div className={currentStep === "step-2" ? undefined : "hidden"}>
            <PurchaseOrderOnboardingStep2
              key={linesResets}
              step1Data={step1Data}
              onboardingData={onboardingData}
              lines={lines}
              pendingCreate={pendingCreate}
              formId={formId}
              onSuccess={handleStep2Success}
              onHeaderFieldErrors={handleHeaderFieldErrors}
              lineErrors={lineErrors}
              onLineErrors={setLineErrors}
              onBack={() => setCurrentStep("step-1")}
            />
          </div>
        )}
      </div>
    </div>
  );
}
