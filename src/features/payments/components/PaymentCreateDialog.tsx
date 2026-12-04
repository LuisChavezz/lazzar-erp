"use client";

import { useState } from "react";
import type { RefObject } from "react";
import { Dialog } from "@radix-ui/themes";
import { StepWizardDialog } from "@/src/components/StepWizardDialog";
import { PendingCreateNotice } from "@/src/components/PendingCreateNotice";
import { DialogHeader } from "@/src/components/DialogHeader";
import { Button } from "@/src/components/Button";
import { ReceiptIcon } from "@/src/components/Icons";
import { DIALOG_WIDTH_SECTIONED_FORM } from "@/src/constants/dialogWidths";
import {
  PAYMENT_WIZARD_STEPS,
  PAYMENT_WIZARD_STEP_LABELS,
  type PaymentWizardStep,
} from "../constants/paymentWizard";
import { createPagoMutationKey, type PagoPendingCreate } from "../hooks/useCreatePago";
import { PaymentCxpStep, type PaymentCxpSelection } from "./PaymentCxpStep";
import PaymentForm from "./PaymentForm";

interface PaymentCreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** El alta pendiente de `PaymentList` (`usePagoPendingCreate`). */
  pendingCreate: PagoPendingCreate;
}

/** Aviso del alta pendiente; lo nombran los botones que bloquea. */
const PENDING_NOTE_ID = "pago-sin-respuesta-note";

/**
 * Alta de pago a proveedor como asistente de dos pasos, en el formato del alta
 * de factura (`StepWizardDialog`):
 *  1. "Cuentas": el proveedor y las cuentas por pagar que cubre, en una sola
 *     moneda.
 *  2. "Pago": la cuenta bancaria (solo activas en esa moneda), los datos del
 *     pago y el importe de cada línea.
 *
 * Regresar al Paso 1 desmonta el 2 y descarta lo capturado; las CxP elegidas se
 * conservan. Mientras el alta (o su reenvío) viaja el diálogo no se cierra
 * (candado del envío y mutación en vuelo). Sin respuesta del servidor, el envío
 * queda pendiente EN LA LISTA (`usePagoPendingCreate`, EC-1030): cerrar y volver
 * a abrir no lo borra, el aviso sale desde el Paso 1 y no se captura otro pago
 * hasta que "Reintentar envío" obtenga una respuesta definitiva.
 */
export function PaymentCreateDialog({ open, onOpenChange, pendingCreate }: PaymentCreateDialogProps) {
  return (
    <StepWizardDialog
      title={
        <DialogHeader
          title="Registrar Pago"
          subtitle="Aplicación contra cuentas por pagar"
          statusColor="emerald"
          icon={ReceiptIcon}
        />
      }
      open={open}
      onOpenChange={onOpenChange}
      maxWidth={DIALOG_WIDTH_SECTIONED_FORM}
      trigger={
        <Button variant="primary" rounded="full" className="hover:scale-105 active:scale-95">
          + Nuevo pago
        </Button>
      }
      steps={PAYMENT_WIZARD_STEPS}
      labels={PAYMENT_WIZARD_STEP_LABELS}
      submitMutationKey={createPagoMutationKey}
      // Solo para lectores de pantalla: sin descripción, Radix avisa en la consola.
      intro={
        <Dialog.Description className="sr-only">
          Elige el proveedor y las cuentas por pagar, y captura la cuenta bancaria y los importes.
        </Dialog.Description>
      }
    >
      {(wizard) => (
        <PaymentCreateWizard
          {...wizard}
          pendingCreate={pendingCreate}
          onCreated={() => onOpenChange(false)}
        />
      )}
    </StepWizardDialog>
  );
}

export function PaymentCreateWizard({
  currentStep,
  goToStep,
  submitLockRef,
  pendingCreate,
  onCreated,
}: {
  currentStep: PaymentWizardStep;
  goToStep: (step: PaymentWizardStep) => void;
  submitLockRef: RefObject<boolean>;
  pendingCreate: PagoPendingCreate;
  onCreated: () => void;
}) {
  // Lo elegido en el Paso 1: se conserva al regresar. Al continuar, las CxP se
  // reemplazan por sus filas VIGENTES, que son las que siembran el Paso 2.
  const [selection, setSelection] = useState<PaymentCxpSelection>({
    proveedor: null,
    cuentas: [],
  });
  if (currentStep === "step-2" && selection.proveedor && selection.cuentas.length > 0) {
    return (
      <PaymentForm
        seed={{ proveedor: selection.proveedor, cuentas: selection.cuentas }}
        onBack={() => goToStep("step-1")}
        onSuccess={onCreated}
        submitLockRef={submitLockRef}
        pendingCreate={pendingCreate}
      />
    );
  }
  // Con un alta sin respuesta no se avanza: el aviso y "Reintentar envío" salen
  // ya en el Paso 1 (al reabrir el diálogo, el asistente arranca aquí).
  const blocked = pendingCreate.isBlocked;
  return (
    <div className="flex flex-col gap-4">
      {blocked && (
        <PendingCreateNotice
          id={PENDING_NOTE_ID}
          documento="pago"
          isRetrying={pendingCreate.isRetrying}
          lastAttempt={pendingCreate.lastAttempt}
          hint={pendingCreate.hint}
          onRetry={() => void pendingCreate.retry()}
        />
      )}
      <PaymentCxpStep
        selection={selection}
        onChange={setSelection}
        onContinue={(cuentas) => {
          if (pendingCreate.isBlocked) return;
          setSelection((prev) => ({ ...prev, cuentas }));
          goToStep("step-2");
        }}
        blockedBy={blocked ? PENDING_NOTE_ID : undefined}
      />
    </div>
  );
}
