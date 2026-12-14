"use client";

import { ItemPickerButton } from "@/src/components/ItemPickerButton";
import { MesaControlProgramadoIndicator } from "@/src/components/MesaControlProgramadoIndicator";
import { onboardingPedidoLabel } from "@/src/features/orders/components/OnboardingPedidoPickerContent";
import type { OnboardingPedidoSelectionStatus } from "@/src/features/orders/utils/onboardingPedidoSelection";
import type { WorkOrderPedidoSelectorRow } from "@/src/interfaces/work-order-pedido-selector.interface";
import type { WorkOrderSaldo } from "@/src/utils/formatWorkOrderProgramado";
import type { FormFieldError } from "@/src/utils/getFieldError";

interface WorkOrderPedidoFieldProps {
  selectedPedido: WorkOrderPedidoSelectorRow | null;
  selectionStatus: OnboardingPedidoSelectionStatus;
  selectedSaldo: WorkOrderSaldo | null;
  /** Error del campo: el de la validación del paso o el del pedido que ya no sirve. */
  error?: FormFieldError;
  /** La confirmación por `ids` falló sin datos: ofrecer reintentarla. */
  isSelectionRetryable: boolean;
  onRetrySelection: () => void;
  onOpenPicker: () => void;
  /** Qué pedidos ofrece el selector (la regla del backend). */
  helpText: string;
}

/**
 * Campo "Pedido" del Paso 1 de OB, OR y OCM (EC-1095): el disparador del
 * selector con búsqueda en servidor, la regla de qué pedidos aparecen y, con un
 * pedido elegible, lo que Mesa de Control le programó (solo informativo: no
 * toca las cantidades del Paso 2). El diálogo lo monta cada paso.
 */
export function WorkOrderPedidoField({
  selectedPedido,
  selectionStatus,
  selectedSaldo,
  error,
  isSelectionRetryable,
  onRetrySelection,
  onOpenPicker,
  helpText,
}: WorkOrderPedidoFieldProps) {
  return (
    <div className="space-y-1.5">
      <ItemPickerButton
        label="Pedido"
        placeholder="Seleccionar pedido..."
        selectedLabel={
          selectedPedido
            ? onboardingPedidoLabel(selectedPedido)
            : selectionStatus === "loading"
              ? "Cargando pedido..."
              : null
        }
        onClick={onOpenPicker}
        error={error}
      />
      {isSelectionRetryable && (
        <p role="alert" className="ml-1 text-xs text-red-600 dark:text-red-400">
          No se pudo confirmar el pedido elegido.{" "}
          <button
            type="button"
            onClick={onRetrySelection}
            className="font-semibold underline cursor-pointer"
          >
            Reintentar
          </button>
        </p>
      )}
      <p className="ml-1 text-[11px] text-slate-500">{helpText}</p>
      {selectedPedido && selectionStatus === "ok" && (
        <MesaControlProgramadoIndicator programado={selectedPedido.programado} saldo={selectedSaldo} />
      )}
    </div>
  );
}
