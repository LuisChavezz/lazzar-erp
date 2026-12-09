"use client";

import { useState } from "react";
import { StepProgressBar } from "@/src/components/StepProgressBar";
import { PendingCreateNotice } from "@/src/components/PendingCreateNotice";
import type { PackingPendingCreate } from "../hooks/useCreatePacking";
import {
  PACKING_WIZARD_STEPS,
  PACKING_WIZARD_STEP_LABELS,
  type PackingWizardStep,
} from "../constants/packingWizardSteps";
import type { PackingCaptureState } from "../constants/packingCapture";
import type { PackingStep1Values } from "../schemas/packing.schema";
import type { PackingOnboardingPicking } from "../interfaces/packing-onboarding.interface";
import { PackingWizardStep1 } from "./PackingWizardStep1";
import { PACKING_PENDING_NOTE_ID, PackingWizardStep2 } from "./PackingWizardStep2";

interface PackingStepManagerProps {
  /** Se llama cuando el flujo termina (packing registrado) o se cierra. */
  onClose: () => void;
  /** Ejecuta una salida, con confirmación si hay captura que se perdería. */
  requestLeave: (leave: () => void) => void;
  /** Estable (un `setState`): el Paso 2 lo usa en un efecto. */
  onCaptureChange: (capture: PackingCaptureState) => void;
  /** El alta pendiente de `PackingForm` (`usePackingPendingCreate`, EC-1082). */
  pendingCreate: PackingPendingCreate;
}

/**
 * Orquestador del asistente de packing (2 pasos), mismo patrón que picking:
 *
 *  - Paso 1 (`PackingWizardStep1`): elige el picking origen. Solo ese
 *    surtido vive en el manager (a diferencia de picking, aquí no hay más
 *    encabezado que capturar en este paso — operador/almacén/empresa/
 *    sucursal/pedido se heredan del picking en el backend), así que
 *    "Regresar" desde el Paso 2 lo conserva. Se guarda la fila entera, no
 *    solo el id: el Paso 1 la vuelve a mostrar fija aunque la búsqueda no la
 *    traiga.
 *  - Paso 2 (`PackingWizardStep2`): carga el pendiente por línea del picking y
 *    captura el encabezado propio de packing (cajas/peso/volumen/
 *    observaciones) + las cantidades a empacar; al registrar, cierra el
 *    diálogo. Su propio estado (encabezado y cantidades) NO sobrevive un
 *    "Regresar" — se remonta limpio, así que antes se pide confirmación
 *    (`requestLeave`). Si el surtido ya no está disponible, se vuelve al
 *    Paso 1 sin él seleccionado.
 */
export function PackingStepManager({
  onClose,
  requestLeave,
  onCaptureChange,
  pendingCreate,
}: PackingStepManagerProps) {
  const [currentStep, setCurrentStep] = useState<PackingWizardStep>(PACKING_WIZARD_STEPS[0]);
  const [selectedPicking, setSelectedPicking] = useState<PackingOnboardingPicking | null>(null);
  const step1: PackingStep1Values = { picking: selectedPicking?.id ?? 0 };

  const handleStep1Next = (picking: PackingOnboardingPicking) => {
    if (pendingCreate.isBlocked) return;
    setSelectedPicking(picking);
    setCurrentStep("step-2");
  };

  return (
    <div className="w-full space-y-6">
      <StepProgressBar
        steps={PACKING_WIZARD_STEPS}
        currentStep={currentStep}
        labels={PACKING_WIZARD_STEP_LABELS}
      />

      <div>
        {currentStep === "step-1" && (
          <div className="space-y-4">
            {/* Con un embarque sin respuesta no se avanza: el aviso y
                «Reintentar envío» salen ya en el Paso 1 (al reabrir el
                diálogo, el asistente arranca aquí). */}
            {pendingCreate.isBlocked && (
              <PendingCreateNotice
                id={PACKING_PENDING_NOTE_ID}
                documento="embarque"
                isRetrying={pendingCreate.isRetrying}
                lastAttempt={pendingCreate.lastAttempt}
                hint={pendingCreate.hint}
                onRetry={() => void pendingCreate.retry()}
              />
            )}
            <PackingWizardStep1
              initialSelected={selectedPicking}
              onNext={handleStep1Next}
              blockedBy={pendingCreate.isBlocked ? PACKING_PENDING_NOTE_ID : undefined}
            />
          </div>
        )}
        {currentStep === "step-2" && (
          <PackingWizardStep2
            step1={step1}
            onBack={() => requestLeave(() => setCurrentStep("step-1"))}
            onPickAnother={() => {
              setSelectedPicking(null);
              setCurrentStep("step-1");
            }}
            onSuccess={onClose}
            onCaptureChange={onCaptureChange}
            pendingCreate={pendingCreate}
          />
        )}
      </div>
    </div>
  );
}
