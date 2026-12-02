"use client";

import { useState } from "react";
import { StepProgressBar } from "@/src/components/StepProgressBar";
import {
  PACKING_WIZARD_STEPS,
  PACKING_WIZARD_STEP_LABELS,
  type PackingWizardStep,
} from "../constants/packingWizardSteps";
import type { PackingCaptureState } from "../constants/packingCapture";
import type { PackingStep1Values } from "../schemas/packing.schema";
import type { PackingOnboardingPicking } from "../interfaces/packing-onboarding.interface";
import { PackingWizardStep1 } from "./PackingWizardStep1";
import { PackingWizardStep2 } from "./PackingWizardStep2";

interface PackingStepManagerProps {
  /** Se llama cuando el flujo termina (packing registrado) o se cierra. */
  onClose: () => void;
  /** Ejecuta una salida, con confirmación si hay captura que se perdería. */
  requestLeave: (leave: () => void) => void;
  /** Estable (un `setState`): el Paso 2 lo usa en un efecto. */
  onCaptureChange: (capture: PackingCaptureState) => void;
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
}: PackingStepManagerProps) {
  const [currentStep, setCurrentStep] = useState<PackingWizardStep>(PACKING_WIZARD_STEPS[0]);
  const [selectedPicking, setSelectedPicking] = useState<PackingOnboardingPicking | null>(null);
  const step1: PackingStep1Values = { picking: selectedPicking?.id ?? 0 };

  const handleStep1Next = (picking: PackingOnboardingPicking) => {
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
          <PackingWizardStep1 initialSelected={selectedPicking} onNext={handleStep1Next} />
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
          />
        )}
      </div>
    </div>
  );
}
