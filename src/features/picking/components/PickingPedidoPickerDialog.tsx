"use client";

import { MainDialog } from "@/src/components/MainDialog";
import { OnboardingPedidoPickerContent } from "@/src/features/orders/components/OnboardingPedidoPickerContent";
import { formatPiezas } from "@/src/utils/formatWorkOrderProgramado";
import type { PickingPedidoSelectorRow } from "../interfaces/picking-onboarding.interface";
import { pickingPedidoSelector } from "../hooks/usePickingOnboarding";

/** Por qué un pedido ya elegido dejó de poderse surtir (`elegible: false`). */
export const PICKING_PEDIDO_INELEGIBLE =
  "Ya no se puede surtir: está cubierto, retenido, sin programar o fue cancelado.";

/**
 * Lo que falta por surtir del pedido: Σ `pendiente` de sus programaciones
 * (`cantidad` si un backend anterior no lo manda).
 */
export const pickingPedidoPendiente = (row: Pick<PickingPedidoSelectorRow, "programaciones">) =>
  row.programaciones.reduce((acc, p) => acc + (Number(p.pendiente ?? p.cantidad) || 0), 0);

/** Segunda línea de cada pedido: lo que falta por surtir. */
const pendienteText = (row: PickingPedidoSelectorRow) => {
  const pendiente = pickingPedidoPendiente(row);
  return pendiente > 0 ? `Faltan ${formatPiezas(pendiente)} por surtir` : "Lo programado ya está surtido";
};

interface PickingPedidoPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pedido ya elegido (resuelto por `ids`), fijo arriba. */
  selected: PickingPedidoSelectorRow | null;
  onSelect: (row: PickingPedidoSelectorRow) => void;
}

function PickerContent({
  selected,
  onConfirm,
  onCancel,
}: {
  selected: PickingPedidoSelectorRow | null;
  onConfirm: (row: PickingPedidoSelectorRow) => void;
  onCancel: () => void;
}) {
  const query = pickingPedidoSelector.useSearchField();
  return (
    <OnboardingPedidoPickerContent<PickingPedidoSelectorRow>
      title="Seleccionar pedido"
      subtitle="Pedidos programados por Mesa de Control con algo por surtir"
      query={query}
      initialSelected={selected}
      balanceText={pendienteText}
      ineligibleReason={PICKING_PEDIDO_INELEGIBLE}
      emptyMessage="No hay pedidos por surtir."
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}

/**
 * Selector del pedido de Nuevo surtido (EC-1095): busca en
 * `wms/pickings/onboarding/pedidos/` (sin el tope de 50 del onboarding). El
 * contenido —y con él la búsqueda— se monta solo mientras está abierto, así
 * que cada apertura arranca con la selección tentativa en lo ya elegido.
 */
export function PickingPedidoPickerDialog({
  open,
  onOpenChange,
  selected,
  onSelect,
}: PickingPedidoPickerDialogProps) {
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
