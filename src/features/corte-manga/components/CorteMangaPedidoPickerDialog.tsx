"use client";

import { MainDialog } from "@/src/components/MainDialog";
import { OnboardingPedidoPickerContent } from "@/src/features/orders/components/OnboardingPedidoPickerContent";
import { formatWorkOrderSaldoText } from "@/src/utils/formatWorkOrderProgramado";
import type { WorkOrderPedidoSelectorRow } from "@/src/interfaces/work-order-pedido-selector.interface";
import { corteMangaPedidoSelector } from "../hooks/useCorteMangaOnboarding";
import { CORTE_MANGA_PEDIDO_INELEGIBLE } from "../constants/corteMangaPedidoPicker";

interface CorteMangaPedidoPickerDialogProps {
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
  const query = corteMangaPedidoSelector.useSearchField();
  return (
    <OnboardingPedidoPickerContent<WorkOrderPedidoSelectorRow>
      title="Seleccionar pedido"
      subtitle="Pedidos programados a Corte de manga con piezas sin orden"
      query={query}
      initialSelected={selected}
      balanceText={formatWorkOrderSaldoText}
      ineligibleReason={CORTE_MANGA_PEDIDO_INELEGIBLE}
      emptyMessage="No hay pedidos disponibles para corte de manga."
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}

/**
 * Selector del pedido de una orden de corte de manga (EC-1095): busca en
 * `orden-corte-manga/onboarding/pedidos/` en vez de descargar todos los
 * pedidos. El contenido —y con él la búsqueda— se monta solo mientras está
 * abierto, así que cada apertura arranca con la selección tentativa en lo ya
 * elegido.
 */
export function CorteMangaPedidoPickerDialog({
  open,
  onOpenChange,
  selected,
  onSelect,
}: CorteMangaPedidoPickerDialogProps) {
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
