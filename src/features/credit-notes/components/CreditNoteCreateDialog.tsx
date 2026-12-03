"use client";

import { useState } from "react";
import type { RefObject } from "react";
import { StepWizardDialog } from "@/src/components/StepWizardDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { Button } from "@/src/components/Button";
import { NotaCreditoIcon } from "@/src/components/Icons";
import { DIALOG_WIDTH_SECTIONED_FORM } from "@/src/constants/dialogWidths";
import type { CuentaPorCobrar } from "@/src/features/accounts-receivable/interfaces/accounts-receivable.interface";
import {
  CREDIT_NOTE_WIZARD_STEPS,
  CREDIT_NOTE_WIZARD_STEP_LABELS,
  type CreditNoteWizardStep,
} from "../constants/creditNoteWizard";
import { createNotaCreditoMutationKey } from "../hooks/useCreateNotaCredito";
import { CreditNoteDialogDescription } from "./CreditNoteDialogDescription";
import { CreditNoteInvoiceStep } from "./CreditNoteInvoiceStep";
import CreditNoteForm from "./CreditNoteForm";

interface CreditNoteCreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Alta de nota de crédito como asistente de dos pasos, en el formato del alta
 * de factura (`StepWizardDialog`):
 *  1. "Factura": la cuenta por cobrar de la factura a acreditar.
 *  2. "Importes": datos, conceptos opcionales, subtotal e impuestos; el total
 *     es su suma. Guardar borrador o emitir.
 *
 * Regresar al Paso 1 desmonta el 2 y descarta lo capturado; la factura elegida
 * se conserva y queda fija arriba del selector. Mientras el alta viaja el
 * diálogo no se cierra (candado del envío y mutación en vuelo).
 */
export function CreditNoteCreateDialog({ open, onOpenChange }: CreditNoteCreateDialogProps) {
  return (
    <StepWizardDialog
      title={
        <DialogHeader
          title="Nueva Nota de Crédito"
          subtitle="Crédito sobre una factura con saldo por cobrar"
          statusColor="violet"
          icon={NotaCreditoIcon}
        />
      }
      open={open}
      onOpenChange={onOpenChange}
      maxWidth={DIALOG_WIDTH_SECTIONED_FORM}
      trigger={
        <Button variant="primary" rounded="full" className="hover:scale-105 active:scale-95">
          + Nueva nota
        </Button>
      }
      steps={CREDIT_NOTE_WIZARD_STEPS}
      labels={CREDIT_NOTE_WIZARD_STEP_LABELS}
      submitMutationKey={createNotaCreditoMutationKey}
      intro={
        <CreditNoteDialogDescription>
          Elige la factura y captura la nota de crédito; guárdala como borrador o emítela.
        </CreditNoteDialogDescription>
      }
    >
      {(wizard) => (
        <CreditNoteCreateWizard {...wizard} onCreated={() => onOpenChange(false)} />
      )}
    </StepWizardDialog>
  );
}

export function CreditNoteCreateWizard({
  currentStep,
  goToStep,
  submitLockRef,
  onCreated,
}: {
  currentStep: CreditNoteWizardStep;
  goToStep: (step: CreditNoteWizardStep) => void;
  submitLockRef: RefObject<boolean>;
  onCreated: () => void;
}) {
  // La cuenta elegida: al regresar al Paso 1 sigue marcada. Al continuar se
  // reemplaza por su fila VIGENTE de la lista, que es la que usa el Paso 2.
  const [cuenta, setCuenta] = useState<CuentaPorCobrar | null>(null);

  if (currentStep === "step-2" && cuenta) {
    return (
      <CreditNoteForm
        cuenta={cuenta}
        onBack={() => goToStep("step-1")}
        onSuccess={onCreated}
        submitLockRef={submitLockRef}
      />
    );
  }
  return (
    <CreditNoteInvoiceStep
      selected={cuenta}
      onSelect={setCuenta}
      onContinue={(vigente) => {
        setCuenta(vigente);
        goToStep("step-2");
      }}
    />
  );
}
