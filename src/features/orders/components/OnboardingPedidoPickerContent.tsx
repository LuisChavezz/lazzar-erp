"use client";

import {
  ServerSearchPickerDialogContent,
  type ServerPickerSearch,
} from "@/src/components/ServerSearchPickerDialogContent";
import type { DialogHeaderStatusColor } from "@/src/constants/dialogStatusColors";
import type { OnboardingPedidoSelectorRow } from "../interfaces/onboarding-pedido-selector.interface";

/** Folio del pedido, o su id si no tiene (`folio` es nullable). */
export const onboardingPedidoFolio = (row: Pick<OnboardingPedidoSelectorRow, "id" | "folio">) =>
  row.folio?.trim() || `Pedido #${row.id}`;

/** "Folio — Cliente": lo que muestra el disparador del selector con el pedido elegido. */
export const onboardingPedidoLabel = (
  row: Pick<OnboardingPedidoSelectorRow, "id" | "folio" | "cliente_nombre">,
) => [onboardingPedidoFolio(row), row.cliente_nombre?.trim()].filter(Boolean).join(" — ");

interface OnboardingPedidoPickerContentProps<T extends OnboardingPedidoSelectorRow> {
  title: string;
  subtitle: string;
  statusColor?: DialogHeaderStatusColor;
  /** Búsqueda en `onboarding/pedidos/` (el hook `use…PedidoSearchField` del módulo). */
  query: ServerPickerSearch<T>;
  /** Pedido ya elegido (resuelto por `ids`), fijo arriba; `null` = ninguno. */
  initialSelected: T | null;
  /** Saldo del pedido como segunda línea (`null` = sin texto). */
  balanceText: (row: T) => string | null;
  /** Por qué un pedido con `elegible: false` ya no se puede elegir. */
  ineligibleReason: string;
  emptyMessage: string;
  onConfirm: (row: T) => void;
  onCancel: () => void;
}

/**
 * Cuerpo del selector de pedidos de los onboardings de Surtido, OB, OR y OCM
 * (EC-1095): busca en `onboarding/pedidos/` y pinta folio, cliente y saldo.
 *
 * Lo que se puede elegir lo decide SOLO `elegible` del backend, nunca el saldo:
 * un pedido retenido o sin programación puede tener saldo y aun así no
 * elegirse. Sin `ids` el backend solo devuelve elegibles, así que el único que
 * puede llegar con `elegible: false` es el ya elegido (fijo arriba, resuelto
 * por `ids`): muestra el motivo, se puede quitar y no se puede confirmar.
 *
 * No incluye el `MainDialog`: el diálogo de cada módulo lo monta solo mientras
 * está abierto, junto con su búsqueda.
 */
export function OnboardingPedidoPickerContent<T extends OnboardingPedidoSelectorRow>({
  title,
  subtitle,
  statusColor,
  query,
  initialSelected,
  balanceText,
  ineligibleReason,
  emptyMessage,
  onConfirm,
  onCancel,
}: OnboardingPedidoPickerContentProps<T>) {
  return (
    <ServerSearchPickerDialogContent<T>
      title={title}
      subtitle={subtitle}
      statusColor={statusColor}
      query={query}
      searchPlaceholder="Buscar pedido por folio o cliente..."
      initialSelected={initialSelected}
      getKey={(row) => row.id}
      getItemDisabledReason={(row) => (row.elegible ? null : ineligibleReason)}
      renderContent={(row) => {
        const balance = balanceText(row);
        return (
          <>
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 truncate">
              {onboardingPedidoFolio(row)}
            </p>
            {row.cliente_nombre && (
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {row.cliente_nombre}
              </p>
            )}
            {balance && (
              <p className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">{balance}</p>
            )}
          </>
        );
      }}
      emptyMessage={emptyMessage}
      noResultsMessage="No se encontraron pedidos"
      errorMessage="Error al buscar los pedidos."
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}
