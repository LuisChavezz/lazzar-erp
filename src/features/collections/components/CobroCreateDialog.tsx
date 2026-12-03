"use client";

import { useState } from "react";
import type { RefObject } from "react";
import { Dialog } from "@radix-ui/themes";
import { StepWizardDialog } from "@/src/components/StepWizardDialog";
import { useLostResponseCheck } from "@/src/hooks/useLostResponseCheck";
import { DialogHeader } from "@/src/components/DialogHeader";
import { Button } from "@/src/components/Button";
import { ReceiptIcon } from "@/src/components/Icons";
import { DIALOG_WIDTH_SECTIONED_FORM } from "@/src/constants/dialogWidths";
import {
  COBRO_WIZARD_STEPS,
  COBRO_WIZARD_STEP_LABELS,
  type CobroWizardStep,
} from "../constants/cobroWizard";
import { saveCobroMutationKey } from "../hooks/useSaveCobro";
import { CobroInvoicesStep, type CobroInvoicesSelection } from "./CobroInvoicesStep";
import { CreateCobroForm } from "./CreateCobroForm";

interface CobroCreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Alta de cobro como asistente de dos pasos, en el formato del alta de factura
 * (`StepWizardDialog`):
 *  1. "Facturas": el cliente y las cuentas por cobrar que cubre, en una sola
 *     moneda; o "Continuar sin facturas" para un borrador vacío.
 *  2. "Cobro": la cuenta bancaria (solo activas en esa moneda), el tipo de
 *     cambio fuera de MXN, los datos del cobro y el importe de cada línea;
 *     "Guardar como borrador" o "Registrar cobro".
 *
 * Regresar al Paso 1 desmonta el 2 y descarta lo capturado; las facturas
 * elegidas se conservan. Mientras el guardado viaja el diálogo no se cierra
 * (candado del envío y mutación en vuelo), y sin respuesta del servidor no se
 * reenvía hasta releer (`useLostResponseCheck`, en el Paso 2). La edición de un
 * borrador sigue siendo una sola pantalla (`CobroDraftEditDialog`).
 */
export function CobroCreateDialog({ open, onOpenChange }: CobroCreateDialogProps) {
  return (
    <StepWizardDialog
      title={
        <DialogHeader
          title="Registrar Cobro"
          subtitle="Aplicación contra cuentas por cobrar"
          statusColor="emerald"
          icon={ReceiptIcon}
        />
      }
      open={open}
      onOpenChange={onOpenChange}
      maxWidth={DIALOG_WIDTH_SECTIONED_FORM}
      trigger={
        <Button variant="primary" rounded="full" className="hover:scale-105 active:scale-95">
          + Nuevo cobro
        </Button>
      }
      steps={COBRO_WIZARD_STEPS}
      labels={COBRO_WIZARD_STEP_LABELS}
      submitMutationKey={saveCobroMutationKey(null)}
      // Solo para lectores de pantalla: sin descripción, Radix avisa en la consola.
      intro={
        <Dialog.Description className="sr-only">
          Elige el cliente y las cuentas por cobrar, y captura la cuenta bancaria y los importes.
        </Dialog.Description>
      }
    >
      {(wizard) => <CobroCreateWizard {...wizard} onCreated={() => onOpenChange(false)} />}
    </StepWizardDialog>
  );
}

export function CobroCreateWizard({
  currentStep,
  goToStep,
  submitLockRef,
  onCreated,
}: {
  currentStep: CobroWizardStep;
  goToStep: (step: CobroWizardStep) => void;
  submitLockRef: RefObject<boolean>;
  onCreated: () => void;
}) {
  // Lo elegido en el Paso 1: se conserva al regresar. Al continuar, las CxC se
  // reemplazan por sus filas VIGENTES, que son las que siembran el Paso 2.
  const [selection, setSelection] = useState<CobroInvoicesSelection>({
    cliente: null,
    cuentas: [],
  });
  // Sin respuesta del guardado, el bloqueo vive aquí y no en el Paso 2: regresar
  // y volver a entrar no lo borra. Cerrar el diálogo sí (desmonta el asistente),
  // como antes de los pasos.
  const lostResponse = useLostResponseCheck();

  if (currentStep === "step-2" && selection.cliente) {
    return (
      <CreateCobroForm
        create={{
          cliente: selection.cliente.id,
          clienteLabel: selection.cliente.label,
          cuentas: selection.cuentas,
        }}
        onBack={() => goToStep("step-1")}
        onSuccess={onCreated}
        submitLockRef={submitLockRef}
        lostResponse={lostResponse}
      />
    );
  }
  return (
    <CobroInvoicesStep
      selection={selection}
      onChange={setSelection}
      onContinue={(cuentas) => {
        setSelection((prev) => ({ ...prev, cuentas }));
        goToStep("step-2");
      }}
    />
  );
}
