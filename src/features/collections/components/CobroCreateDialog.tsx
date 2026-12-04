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
  COBRO_WIZARD_STEPS,
  COBRO_WIZARD_STEP_LABELS,
  type CobroWizardStep,
} from "../constants/cobroWizard";
import { saveCobroMutationKey, type CobroPendingCreate } from "../hooks/useSaveCobro";
import { CobroInvoicesStep, type CobroInvoicesSelection } from "./CobroInvoicesStep";
import { CreateCobroForm } from "./CreateCobroForm";

interface CobroCreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** El alta pendiente de `CollectionList` (`useCobroPendingCreate`). */
  pendingCreate: CobroPendingCreate;
}

/** Aviso del alta pendiente; lo nombran los botones que bloquea. */
const PENDING_NOTE_ID = "cobro-sin-respuesta-note";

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
 * elegidas se conservan. Mientras el guardado (o su reenvío) viaja el diálogo no
 * se cierra (candado del envío y mutación en vuelo). Sin respuesta del servidor,
 * el envío queda pendiente EN LA LISTA (`useCobroPendingCreate`, EC-1030): cerrar
 * y volver a abrir no lo borra, el aviso sale desde el Paso 1 y no se captura
 * otro cobro (ni un borrador) hasta que "Reintentar envío" obtenga una respuesta
 * definitiva. La edición de un borrador sigue siendo una sola pantalla
 * (`CobroDraftEditDialog`).
 */
export function CobroCreateDialog({ open, onOpenChange, pendingCreate }: CobroCreateDialogProps) {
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
      {(wizard) => (
        <CobroCreateWizard
          {...wizard}
          pendingCreate={pendingCreate}
          onCreated={() => onOpenChange(false)}
        />
      )}
    </StepWizardDialog>
  );
}

export function CobroCreateWizard({
  currentStep,
  goToStep,
  submitLockRef,
  pendingCreate,
  onCreated,
}: {
  currentStep: CobroWizardStep;
  goToStep: (step: CobroWizardStep) => void;
  submitLockRef: RefObject<boolean>;
  pendingCreate: CobroPendingCreate;
  onCreated: () => void;
}) {
  // Lo elegido en el Paso 1: se conserva al regresar. Al continuar, las CxC se
  // reemplazan por sus filas VIGENTES, que son las que siembran el Paso 2.
  const [selection, setSelection] = useState<CobroInvoicesSelection>({
    cliente: null,
    cuentas: [],
  });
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
          documento="cobro"
          isRetrying={pendingCreate.isRetrying}
          lastAttempt={pendingCreate.lastAttempt}
          hint={pendingCreate.hint}
          onRetry={() => void pendingCreate.retry()}
        />
      )}
      <CobroInvoicesStep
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
