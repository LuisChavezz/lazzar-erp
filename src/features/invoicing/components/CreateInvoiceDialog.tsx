"use client";

/**
 * CreateInvoiceDialog
 *
 * Asistente de **dos pasos** para facturar un pedido por piezas
 * (`/finanzas/facturas/onboarding/`):
 *  1. Elegir el pedido.
 *  2. Capturar las piezas por talla de ESTA factura (parcial y repetible: el
 *     pedido puede facturarse en varias parcialidades hasta agotar lo
 *     pendiente). La factura nace en estatus `Borrador`.
 *
 * El cuerpo vive en un componente interno que `MainDialog` monta como
 * `children`; al cerrarse, Radix lo desmonta y el estado (pedido elegido,
 * piezas capturadas, resultado) se reinicia al reabrir.
 *
 * No se cierra (X, Cerrar, Esc) mientras el alta viaja: el candado del envío
 * (`submitLockRef`, tomado de forma síncrona al pulsar "Crear factura") o la
 * mutación en vuelo (`queryClient.isMutating`, también síncrono) lo impiden.
 * Cerrar a medias escondería el folio de la factura creada. El marco (diálogo,
 * barra de pasos, candado y bloqueo del cierre) es `StepWizardDialog`.
 */

import { useState } from "react";
import type { RefObject } from "react";
import { Dialog } from "@radix-ui/themes";
import { StepWizardDialog } from "@/src/components/StepWizardDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { Button } from "@/src/components/Button";
import {
  INVOICE_WIZARD_STEPS,
  INVOICE_WIZARD_STEP_LABELS,
  type InvoiceWizardStep,
} from "../constants/invoiceWizard";
import { InvoiceOrderSelector } from "./InvoiceOrderSelector";
import type { PedidoListItem } from "@/src/features/orders/interfaces/order.interface";
import { INVOICE_PENDING_NOTE_ID, InvoiceOnboardingStep2 } from "./InvoiceOnboardingStep2";
import { PendingCreateNotice } from "@/src/components/PendingCreateNotice";
import {
  createInvoiceFromOnboardingMutationKey,
  type InvoicePendingCreate,
} from "../hooks/useCreateInvoiceFromOnboarding";

interface CreateInvoiceDialogProps {
  /** Si el diálogo está abierto. Lo controla el padre. */
  open: boolean;
  /** Solicita abrir/cerrar el diálogo. */
  onOpenChange: (open: boolean) => void;
  /**
   * El alta pendiente de `InvoiceList` (`useInvoicePendingCreate`, EC-1082):
   * vive fuera del diálogo, así que cerrar y volver a abrir no la borra.
   */
  pendingCreate: InvoicePendingCreate;
}

export function CreateInvoiceDialog({ open, onOpenChange, pendingCreate }: CreateInvoiceDialogProps) {
  return (
    <StepWizardDialog
      title={
        <DialogHeader
          title="Nueva factura"
          subtitle="Factura las piezas pendientes de un pedido"
          statusColor="sky"
        />
      }
      open={open}
      onOpenChange={onOpenChange}
      maxWidth="760px"
      steps={INVOICE_WIZARD_STEPS}
      labels={INVOICE_WIZARD_STEP_LABELS}
      submitMutationKey={createInvoiceFromOnboardingMutationKey}
      // Solo para lectores de pantalla: sin descripción, Radix avisa en la consola.
      intro={
        <Dialog.Description className="sr-only">
          Elige el pedido y captura las piezas por talla que vas a facturar.
        </Dialog.Description>
      }
    >
      {(wizard) => <CreateInvoiceWizard {...wizard} pendingCreate={pendingCreate} />}
    </StepWizardDialog>
  );
}

function CreateInvoiceWizard({
  currentStep,
  goToStep,
  submitLockRef,
  pendingCreate,
}: {
  currentStep: InvoiceWizardStep;
  goToStep: (step: InvoiceWizardStep) => void;
  submitLockRef: RefObject<boolean>;
  pendingCreate: InvoicePendingCreate;
}) {
  // El pedido elegido COMPLETO (del listado), no solo su id: al regresar al
  // Paso 1 el selector lo fija arriba aunque la búsqueda ya no lo traiga.
  const [selectedOrder, setSelectedOrder] = useState<PedidoListItem | null>(null);
  const pedidoId = selectedOrder?.id ?? 0;
  // Moneda del pedido elegido (PK): el onboarding no la expone y la factura nace
  // en ella, así que el Paso 2 la usa para pintar el estimado.
  const monedaId = selectedOrder?.moneda ?? 0;

  return (
    <>
      {currentStep === "step-1" && (
        <>
          {/* Con una factura sin respuesta no se avanza: el aviso y
              «Reintentar envío» salen ya en el Paso 1 (al reabrir el diálogo,
              el asistente arranca aquí). */}
          {pendingCreate.isBlocked && (
            <PendingCreateNotice
              id={INVOICE_PENDING_NOTE_ID}
              documento="factura"
              isRetrying={pendingCreate.isRetrying}
              lastAttempt={pendingCreate.lastAttempt}
              hint={pendingCreate.hint}
              onRetry={() => void pendingCreate.retry()}
            />
          )}
          {/* Selección de pedido sin <form>: Enter en la búsqueda no tiene
              envío implícito que prevenir. Avanzar no crea nada todavía. */}
          <InvoiceOrderSelector selectedOrder={selectedOrder} onSelect={setSelectedOrder} />
          <div className="flex items-center justify-between gap-3 pt-2">
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {selectedOrder
                ? `Pedido elegido: ${selectedOrder.folio ?? `#${selectedOrder.id}`}`
                : "Elige el pedido que vas a facturar."}
            </p>
            <Button
              variant="primary"
              disabled={pedidoId <= 0 || pendingCreate.isBlocked}
              aria-describedby={pendingCreate.isBlocked ? INVOICE_PENDING_NOTE_ID : undefined}
              onClick={() => {
                if (pendingCreate.isBlocked) return;
                goToStep("step-2");
              }}
            >
              Continuar
            </Button>
          </div>
        </>
      )}

      {/* Se monta al entrar al Paso 2 y se desmonta al regresar: cada entrada
          recarga lo pendiente (ver `useInvoiceOnboarding`) y descarta lo
          capturado para otro pedido. */}
      {currentStep === "step-2" && (
        <InvoiceOnboardingStep2
          pedidoId={pedidoId}
          monedaId={monedaId}
          onBack={() => goToStep("step-1")}
          submitLockRef={submitLockRef}
          pendingCreate={pendingCreate}
        />
      )}
    </>
  );
}
