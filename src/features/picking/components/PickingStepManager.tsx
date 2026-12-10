"use client";

import { useState } from "react";
import { StepProgressBar } from "@/src/components/StepProgressBar";
import { PendingCreateNotice } from "@/src/components/PendingCreateNotice";
import type { PickingPendingCreate } from "../hooks/useCreatePicking";
import {
  PICKING_WIZARD_STEPS,
  PICKING_WIZARD_STEP_LABELS,
  type PickingWizardStep,
} from "../constants/pickingWizardSteps";
import {
  createEmptyPickingHeaderValues,
  type PickingHeaderValues,
} from "../schemas/picking.schema";
import { PickingWizardStep1 } from "./PickingWizardStep1";
import { PICKING_PENDING_NOTE_ID, PickingWizardStep2 } from "./PickingWizardStep2";

interface PickingStepManagerProps {
  /** Se llama cuando el flujo termina (picking registrado) o se cierra. */
  onClose: () => void;
  /** El alta pendiente de `PickingForm` (`usePickingPendingCreate`, EC-1082). */
  pendingCreate: PickingPendingCreate;
}

/**
 * Orquestador del asistente de picking parcial (2 pasos), mismo patrón que
 * recepciones/órdenes de compra:
 *
 *  - Paso 1 (`PickingWizardStep1`): elige pedido/almacén + encabezado y captura
 *    los valores. El encabezado vive AQUÍ como fuente de la verdad, así que
 *    "Regresar" desde el Paso 2 lo conserva.
 *  - Paso 2 (`PickingWizardStep2`): carga el pendiente por talla del pedido y
 *    captura las cantidades a surtir; al registrar, cierra el diálogo.
 */
export function PickingStepManager({ onClose, pendingCreate }: PickingStepManagerProps) {
  const [currentStep, setCurrentStep] = useState<PickingWizardStep>(PICKING_WIZARD_STEPS[0]);
  const [header, setHeader] = useState<PickingHeaderValues>(() =>
    createEmptyPickingHeaderValues(),
  );

  const handleStep1Next = (values: PickingHeaderValues) => {
    if (pendingCreate.isBlocked) return;
    setHeader(values);
    setCurrentStep("step-2");
  };

  return (
    <div className="w-full space-y-6">
      <StepProgressBar
        steps={PICKING_WIZARD_STEPS}
        currentStep={currentStep}
        labels={PICKING_WIZARD_STEP_LABELS}
      />

      <div>
        {currentStep === "step-1" && (
          <div className="space-y-4">
            {/* Con un surtido sin respuesta no se avanza: el aviso y
                «Reintentar envío» salen ya en el Paso 1 (al reabrir el
                diálogo, el asistente arranca aquí). */}
            {pendingCreate.isBlocked && (
              <PendingCreateNotice
                id={PICKING_PENDING_NOTE_ID}
                documento="surtido"
                isRetrying={pendingCreate.isRetrying}
                lastAttempt={pendingCreate.lastAttempt}
                hint={pendingCreate.hint}
                onRetry={() => void pendingCreate.retry()}
              />
            )}
            <PickingWizardStep1
              initialValues={header}
              onNext={handleStep1Next}
              blockedBy={pendingCreate.isBlocked ? PICKING_PENDING_NOTE_ID : undefined}
            />
          </div>
        )}
        {currentStep === "step-2" && (
          <PickingWizardStep2
            header={header}
            onBack={() => setCurrentStep("step-1")}
            onSuccess={onClose}
            pendingCreate={pendingCreate}
          />
        )}
      </div>
    </div>
  );
}
