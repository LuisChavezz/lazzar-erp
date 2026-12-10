"use client";

import { useRef, useState } from "react";
import { ConfirmDialog } from "@/src/components/ConfirmDialog";
import { MainDialog } from "@/src/components/MainDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { Button } from "@/src/components/Button";
import { PackingIcon } from "@/src/components/Icons";
import { PackingStepManager } from "./PackingStepManager";
import { PACKING_CAPTURE_CLEAN, type PackingCaptureState } from "../constants/packingCapture";
import { usePackingPendingCreate } from "../hooks/useCreatePacking";

/**
 * Punto de entrada de la captura de packing: botón que abre el asistente de 2
 * pasos (elegir picking origen → empacar líneas). El contenido —y con él las
 * llamadas al onboarding— solo se monta cuando el diálogo está abierto, y se
 * re-monta limpio en cada apertura (sin estado residual del paso). Mismo
 * patrón que `PickingForm`.
 *
 * Toda salida que pierde lo capturado (Escape, la X y "Regresar") pasa por
 * `requestLeave`: no hace nada durante el envío y pide confirmación si hay
 * cambios. Cerrar tras registrar no pasa por ahí, porque ya no hay qué perder.
 */
export const PackingForm = () => {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [capture, setCapture] = useState<PackingCaptureState>(PACKING_CAPTURE_CLEAN);
  // Salida en espera de confirmación: cerrar el diálogo o volver al Paso 1.
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
  // El control enfocado al pedir la confirmación, para devolverle el foco.
  const focusBeforeConfirmRef = useRef<Element | null>(null);
  const wizardRef = useRef<HTMLDivElement>(null);
  // El alta PENDIENTE (EC-1082) vive aquí, fuera del contenido que se
  // desmonta: si un embarque se queda sin respuesta, cerrar y volver a abrir no
  // pierde su `Idempotency-Key` ni su cuerpo, y no se captura otro hasta
  // «Reintentar envío». Si el reenvío lo confirma, se cierra el asistente.
  const pendingCreate = usePackingPendingCreate({
    onDone: () => {
      setPendingLeave(null);
      setIsDialogOpen(false);
    },
  });

  // También descarta una salida en espera: si el envío termina con la
  // confirmación abierta, no debe reaparecer en el siguiente embarque.
  const closeDialog = () => {
    setPendingLeave(null);
    setIsDialogOpen(false);
  };

  const requestLeave = (leave: () => void) => {
    if (capture.isPending) return;
    // Con un embarque sin respuesta no se pierde nada al salir: el envío sigue
    // pendiente aquí y la captura está bloqueada. Preguntar "¿Descartar?" haría
    // creer que el embarque se perdió.
    if (capture.isDirty && !pendingCreate.isBlocked) {
      focusBeforeConfirmRef.current = document.activeElement;
      setPendingLeave(() => leave);
      return;
    }
    leave();
  };

  // "Seguir empacando" vuelve al control de antes. Si ya no existe (se volvió
  // al Paso 1), va al primer control del paso, o al paso mientras carga. Al
  // cerrar el asistente no queda ninguno y `MainDialog` enfoca su botón.
  const restoreFocus = (event: Event) => {
    event.preventDefault();
    const previous = focusBeforeConfirmRef.current;
    focusBeforeConfirmRef.current = null;
    if (previous instanceof HTMLElement && previous.isConnected) {
      previous.focus();
      return;
    }
    const wizard = wizardRef.current;
    (wizard?.querySelector<HTMLElement>("input:enabled, button:enabled") ?? wizard)?.focus();
  };

  return (
    <MainDialog
      open={isDialogOpen}
      onOpenChange={(open) => {
        if (open) setIsDialogOpen(true);
        else requestLeave(closeDialog);
      }}
      title={
        <DialogHeader
          title="Nuevo Embarque"
          subtitle="Empaque de la mercancía de un surtido"
          statusColor="sky"
        />
      }
      maxWidth="820px"
      showCloseButton={false}
      trigger={
        <Button variant="primary">
          <PackingIcon className="w-4 h-4" />
          Nuevo embarque
        </Button>
      }
    >
      {isDialogOpen && (
        <div ref={wizardRef} tabIndex={-1} className="focus:outline-none">
          <PackingStepManager
            onClose={closeDialog}
            requestLeave={requestLeave}
            onCaptureChange={setCapture}
            pendingCreate={pendingCreate}
          />
        </div>
      )}
      <ConfirmDialog
        open={pendingLeave !== null}
        onOpenChange={(open) => {
          if (!open) setPendingLeave(null);
        }}
        title="¿Descartar la captura?"
        description="Se perderán el reparto en cajas, los pesos y la nota."
        confirmText="Descartar"
        cancelText="Seguir empacando"
        // Abierta justo antes de que empezara el envío: espera a que termine.
        busy={capture.isPending}
        onConfirm={() => pendingLeave?.()}
        onCloseAutoFocus={restoreFocus}
      />
    </MainDialog>
  );
};
