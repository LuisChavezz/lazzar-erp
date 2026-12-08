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
import { PurchaseOrderOnboardingStep2 } from "./PurchaseOrderOnboardingStep2";
import type { PurchaseOrderHeaderFieldErrors } from "../utils/purchaseOrderHeaderErrors";
import { usePedidoSelectionMemory } from "../hooks/usePedidoSelectionMemory";
import { useRememberedWarehouse } from "@/src/features/warehouses/hooks/useRememberedWarehouse";

interface PurchaseOrderOnboardingStepManagerProps {
  /** Called when the onboarding flow should close (e.g. after Step 2 succeeds). */
  onClose?: () => void;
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
}: PurchaseOrderOnboardingStepManagerProps) {
  const [currentStep, setCurrentStep] = useState<OnboardingStep>(STEPS[0]);
  const [step1Data, setStep1Data] =
    useState<PurchaseOrderEncabezados | null>(null);
  // Errores por campo con los que el backend rechazó el encabezado: el Step 1
  // los muestra bajo su campo al volver a él.
  const [headerErrors, setHeaderErrors] = useState<PurchaseOrderHeaderFieldErrors>({});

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

  /** El POST del encabezado se rechazó por campos: se corrigen en el Step 1. */
  const handleHeaderFieldErrors = (errors: PurchaseOrderHeaderFieldErrors) => {
    setHeaderErrors(errors);
    setCurrentStep("step-1");
  };

  return (
    <div className="w-full space-y-4">
      <StepProgressBar
        steps={STEPS}
        currentStep={currentStep}
        labels={STEP_LABELS}
      />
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
          seleccionados", encabezado ya creado) se perdería en silencio: "Volver"
          existe justamente para no perder lo capturado, y reelegir decenas de
          productos en un catálogo de miles es mucho más caro que recapturar el
          encabezado. Solo se remonta (`key`) cuando el Step 1 descarta los
          renglones al cambiar el tipo de compra; ahí no hay encabezado creado,
          porque con uno pendiente "Volver" está deshabilitado.
        */}
        {step1Data !== null && (
          <div className={currentStep === "step-2" ? undefined : "hidden"}>
            <PurchaseOrderOnboardingStep2
              key={linesResets}
              step1Data={step1Data}
              onboardingData={onboardingData}
              lines={lines}
              onSuccess={handleStep2Success}
              onHeaderFieldErrors={handleHeaderFieldErrors}
              onBack={() => setCurrentStep("step-1")}
            />
          </div>
        )}
      </div>
    </div>
  );
}
