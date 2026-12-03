"use client";

import { useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { useQueryClient, type MutationKey } from "@tanstack/react-query";
import { MainDialog } from "@/src/components/MainDialog";
import { StepProgressBar } from "@/src/components/StepProgressBar";

/** Lo que el asistente entrega a su contenido en cada render. */
export interface StepWizardControls<S extends string> {
  currentStep: S;
  goToStep: (step: S) => void;
  /**
   * Candado del envío. El paso que envía lo toma de forma SÍNCRONA con
   * `runWithSubmitLock` (`src/utils/actionLocks.ts`): el segundo clic o Enter
   * no hace nada, y mientras está tomado el diálogo no se cierra.
   */
  submitLockRef: RefObject<boolean>;
}

interface StepWizardDialogProps<S extends string> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  maxWidth?: string;
  /** Botón que abre el diálogo (opcional: el padre puede abrirlo él mismo). */
  trigger?: ReactNode;
  steps: readonly S[];
  labels: Record<S, string>;
  /**
   * Llave de la mutación del alta. Con ella en vuelo (`isMutating`, síncrono),
   * tampoco se cierra: cubre el instante en que el candado ya se soltó y la
   * mutación aún no terminó.
   */
  submitMutationKey: MutationKey;
  /** Antes de la barra de pasos (p. ej. la descripción `sr-only` del diálogo). */
  intro?: ReactNode;
  children: (wizard: StepWizardControls<S>) => ReactNode;
}

/**
 * Asistente de alta por pasos: `MainDialog` + `StepProgressBar` + el paso en
 * curso + el candado del envío. Es el formato del alta de factura
 * (`CreateInvoiceDialog`), que también lo usa.
 *
 * - El paso vive DENTRO del contenido del diálogo, que Radix desmonta al
 *   cerrar: cada apertura arranca en el primer paso y sin nada capturado.
 * - Qué se conserva al regresar lo decide el contenido: el patrón es montar
 *   cada paso solo mientras está en curso, de modo que regresar al primero
 *   descarta lo capturado en el segundo.
 * - No se cierra (X, Cerrar, Esc) mientras el envío viaja: ni con el candado
 *   tomado ni con la mutación del alta en vuelo. Cerrar a medias escondería
 *   el resultado del alta.
 */
export function StepWizardDialog<S extends string>({
  open,
  onOpenChange,
  title,
  maxWidth,
  trigger,
  steps,
  labels,
  submitMutationKey,
  intro,
  children,
}: StepWizardDialogProps<S>) {
  const queryClient = useQueryClient();
  // Se lee en el handler, no en render: vale desde el mismo clic.
  const submitLockRef = useRef(false);

  const handleOpenChange = (next: boolean) => {
    const submitting =
      submitLockRef.current || queryClient.isMutating({ mutationKey: submitMutationKey }) > 0;
    if (!next && submitting) return;
    onOpenChange(next);
  };

  return (
    <MainDialog
      title={title}
      open={open}
      onOpenChange={handleOpenChange}
      maxWidth={maxWidth}
      trigger={trigger}
    >
      {intro}
      <StepWizardBody steps={steps} labels={labels} submitLockRef={submitLockRef}>
        {children}
      </StepWizardBody>
    </MainDialog>
  );
}

function StepWizardBody<S extends string>({
  steps,
  labels,
  submitLockRef,
  children,
}: {
  steps: readonly S[];
  labels: Record<S, string>;
  submitLockRef: RefObject<boolean>;
  children: (wizard: StepWizardControls<S>) => ReactNode;
}) {
  const [currentStep, setCurrentStep] = useState<S>(steps[0]);

  return (
    <div className="flex flex-col gap-4">
      <StepProgressBar steps={steps} currentStep={currentStep} labels={labels} />
      {children({ currentStep, goToStep: setCurrentStep, submitLockRef })}
    </div>
  );
}
