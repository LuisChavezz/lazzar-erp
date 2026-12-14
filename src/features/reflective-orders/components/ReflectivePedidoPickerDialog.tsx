"use client";

import { MainDialog } from "@/src/components/MainDialog";
import { OnboardingPedidoPickerContent } from "@/src/features/orders/components/OnboardingPedidoPickerContent";
import { formatWorkOrderSaldoText } from "@/src/utils/formatWorkOrderProgramado";
import type { WorkOrderPedidoSelectorRow } from "@/src/interfaces/work-order-pedido-selector.interface";
import { reflectivePedidoSelector } from "../hooks/useReflectiveOnboarding";
import { REFLECTIVE_PEDIDO_INELEGIBLE } from "../constants/reflectivePedidoPicker";

interface ReflectivePedidoPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pedido ya elegido (resuelto por `ids`), fijo arriba. */
  selected: WorkOrderPedidoSelectorRow | null;
  onSelect: (row: WorkOrderPedidoSelectorRow) => void;
}

function PickerContent({
  selected,
  onConfirm,
  onCancel,
}: {
  selected: WorkOrderPedidoSelectorRow | null;
  onConfirm: (row: WorkOrderPedidoSelectorRow) => void;
  onCancel: () => void;
}) {
  const query = reflectivePedidoSelector.useSearchField();
  return (
    <OnboardingPedidoPickerContent<WorkOrderPedidoSelectorRow>
      title="Seleccionar pedido"
      subtitle="Pedidos programados a Reflejante con piezas pendientes"
      query={query}
      initialSelected={selected}
      balanceText={formatWorkOrderSaldoText}
      ineligibleReason={REFLECTIVE_PEDIDO_INELEGIBLE}
      emptyMessage="No hay pedidos disponibles para reflejante."
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}

/**
 * Selector del pedido de una orden de reflejante (EC-1095): busca en
 * `orden-reflejante/onboarding/pedidos/` en vez de descargar todos los
 * pedidos. El contenido —y con él la búsqueda— se monta solo mientras está
 * abierto, así que cada apertura arranca con la selección tentativa en lo ya
 * elegido.
 */
export function ReflectivePedidoPickerDialog({
  open,
  onOpenChange,
  selected,
  onSelect,
}: ReflectivePedidoPickerDialogProps) {
  return (
    <MainDialog open={open} onOpenChange={onOpenChange} title="" maxWidth="560px" showCloseButton={false}>
      {open && (
        <PickerContent
          selected={selected}
          onConfirm={(row) => {
            onSelect(row);
            onOpenChange(false);
          }}
          onCancel={() => onOpenChange(false)}
        />
      )}
    </MainDialog>
  );
}
