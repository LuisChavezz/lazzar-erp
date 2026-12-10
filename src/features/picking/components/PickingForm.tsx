"use client";

import { useState } from "react";
import { MainDialog } from "@/src/components/MainDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { Button } from "@/src/components/Button";
import { PlusIcon } from "@/src/components/Icons";
import { PickingStepManager } from "./PickingStepManager";
import { usePickingPendingCreate } from "../hooks/useCreatePicking";

/**
 * Punto de entrada de la captura de picking: botón que abre el asistente de 2
 * pasos (elegir pedido/almacén → surtir cantidades por talla). El contenido —y
 * con él las llamadas al onboarding— solo se monta cuando el diálogo está
 * abierto, y se re-monta limpio en cada apertura (sin estado residual del paso).
 *
 * El alta PENDIENTE (`usePickingPendingCreate`, EC-1082) vive AQUÍ, fuera del
 * contenido que se desmonta: si un surtido se queda sin respuesta, cerrar y
 * volver a abrir no pierde su `Idempotency-Key` ni su cuerpo, el aviso sale
 * desde el Paso 1 y no se captura otro hasta «Reintentar envío».
 */
export const PickingForm = () => {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const pendingCreate = usePickingPendingCreate({ onDone: () => setIsDialogOpen(false) });

  return (
    <MainDialog
      open={isDialogOpen}
      onOpenChange={setIsDialogOpen}
      title={
        <DialogHeader
          title="Nuevo Surtido"
          subtitle="Surtido parcial de un pedido por tallas"
          statusColor="sky"
        />
      }
      maxWidth="820px"
      showCloseButton={false}
      trigger={
        <Button variant="primary">
          <PlusIcon className="w-4 h-4" />
          Nuevo surtido
        </Button>
      }
    >
      {isDialogOpen && (
        <PickingStepManager
          onClose={() => setIsDialogOpen(false)}
          pendingCreate={pendingCreate}
        />
      )}
    </MainDialog>
  );
};
