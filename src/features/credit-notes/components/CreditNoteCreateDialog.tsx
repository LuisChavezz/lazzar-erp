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
import { PendingCreateNotice } from "@/src/components/PendingCreateNotice";
import {
  createNotaCreditoMutationKey,
  type NotaCreditoPendingCreate,
} from "../hooks/useCreateNotaCredito";
import { CreditNoteDialogDescription } from "./CreditNoteDialogDescription";
import { CreditNoteInvoiceStep } from "./CreditNoteInvoiceStep";
import CreditNoteForm from "./CreditNoteForm";

interface CreditNoteCreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * El alta pendiente de la lista (`useNotaCreditoPendingCreate`, EC-1110):
   * cerrar y volver a abrir el diálogo no pierde su `Idempotency-Key`.
   */
  pendingCreate: NotaCreditoPendingCreate;
}

/** Id del aviso del envío pendiente en el Paso 1. */
const PENDING_NOTE_ID = "nota-credito-pendiente-paso-1";

/**
 * Alta de nota de crédito como asistente de dos pasos, en el formato del alta
 * de factura (`StepWizardDialog`):
 *  1. "Factura": la cuenta por cobrar de la factura a acreditar.
 *  2. "Importes": datos, conceptos opcionales, subtotal e impuestos; el total
 *     es su suma. Guardar borrador o emitir.
 *
 * Regresar al Paso 1 desmonta el 2 y descarta lo capturado; la factura elegida
 * se conserva y queda fija arriba del selector. Mientras el alta viaja el
 * diálogo no se cierra (candado del envío y mutación en vuelo). Si el alta se
 * quedó sin respuesta, el diálogo sí se cierra: el envío pendiente vive en la
 * lista y al reabrir el Paso 1 lo muestra con «Reintentar envío».
 */
export function CreditNoteCreateDialog({ open, onOpenChange, pendingCreate }: CreditNoteCreateDialogProps) {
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
        <CreditNoteCreateWizard
          {...wizard}
          pendingCreate={pendingCreate}
          onCreated={() => onOpenChange(false)}
        />
      )}
    </StepWizardDialog>
  );
}

export function CreditNoteCreateWizard({
  currentStep,
  goToStep,
  submitLockRef,
  pendingCreate,
  onCreated,
}: {
  currentStep: CreditNoteWizardStep;
  goToStep: (step: CreditNoteWizardStep) => void;
  submitLockRef: RefObject<boolean>;
  pendingCreate: NotaCreditoPendingCreate;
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
        pendingCreate={pendingCreate}
      />
    );
  }
  // Con un alta sin respuesta no se avanza: el aviso y «Reintentar envío» salen
  // ya en el Paso 1 (al reabrir el diálogo, el asistente arranca aquí).
  const blocked = pendingCreate.isBlocked;
  return (
    <div className="flex flex-col gap-4">
      {blocked && (
        <PendingCreateNotice
          id={PENDING_NOTE_ID}
          documento="nota de crédito"
          isRetrying={pendingCreate.isRetrying}
          lastAttempt={pendingCreate.lastAttempt}
          hint={pendingCreate.hint}
          onRetry={() => void pendingCreate.retry()}
        />
      )}
      <CreditNoteInvoiceStep
        selected={cuenta}
        onSelect={setCuenta}
        onContinue={(vigente) => {
          if (pendingCreate.isBlocked) return;
          setCuenta(vigente);
          goToStep("step-2");
        }}
        blockedBy={blocked ? PENDING_NOTE_ID : undefined}
      />
    </div>
  );
}
