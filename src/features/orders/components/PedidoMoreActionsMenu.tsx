"use client";

import type { Ref } from "react";
import { ActionMenu, type ActionMenuItem } from "@/src/components/ActionMenu";
import { Button } from "@/src/components/Button";
import {
  BanIcon,
  CheckCircleIcon,
  DotsVerticalIcon,
  InventariosIcon,
  LockIcon,
} from "@/src/components/Icons";
import type { DigitalStockModule } from "@/src/features/digital-stock/constants/digitalStockTable";
import { useDigitalStockOrderLink } from "@/src/features/digital-stock/hooks/useDigitalStockOrderLink";
import { DIGITAL_STOCK_ORDER_LINK_TITLE } from "@/src/features/digital-stock/utils/digitalStockOrderLink";

interface PedidoMoreActionsMenuProps {
  /** Variantes de las tallas del pedido (sin las muestras), para "Ver stock digital". */
  variantIds: readonly (number | null | undefined)[];
  sucursalId: number | null | undefined;
  stockModule: DigitalStockModule;
  /** Retener o Liberar, la que aplica; `null` = ninguna. Lo decide la página. */
  retencionAction: "retener" | "liberar" | null;
  /** ¿Se ofrece "Cancelar pedido"? Lo decide la página. */
  canCancel: boolean;
  onRetener: () => void;
  onLiberar: () => void;
  onCancel: () => void;
  /**
   * Ref del botón "Más acciones": la página devuelve ahí el foco al cerrar los
   * diálogos que abre el menú (el item que los abrió ya no existe).
   */
  triggerRef?: Ref<HTMLButtonElement>;
}

/**
 * "Más acciones" de la cabecera del detalle de pedido (EC-1079): las acciones
 * ocasionales o de consulta, fuera de la barra. En este orden: Ver stock
 * digital, Retener o Liberar y, separada y en rojo, Cancelar pedido.
 *
 * Solo pinta: qué acción aplica lo decide la página con sus reglas de siempre,
 * y los diálogos (y su estado) viven en la página, fuera del menú, así que
 * cerrarlo al elegir no los desmonta. "Ver stock digital" sigue la misma regla
 * que su botón (`useDigitalStockOrderLink`): oculto mientras la sesión carga,
 * deshabilitado con su motivo con más de 200 SKUs. Sin ningún item visible no
 * hay menú.
 */
export function PedidoMoreActionsMenu({
  variantIds,
  sucursalId,
  stockModule,
  retencionAction,
  canCancel,
  onRetener,
  onLiberar,
  onCancel,
  triggerRef,
}: PedidoMoreActionsMenuProps) {
  const stock = useDigitalStockOrderLink({
    variantIds,
    sucursalId,
    preferredModule: stockModule,
  });

  const items: ActionMenuItem[] = [
    {
      label: "Ver stock digital",
      icon: InventariosIcon,
      visible: stock !== null,
      href: stock?.kind === "ok" ? stock.href : undefined,
      // Qué abre, solo con el enlace activo; el motivo de deshabilitado va en
      // `description`.
      title: stock?.kind === "ok" ? DIGITAL_STOCK_ORDER_LINK_TITLE : undefined,
      disabled: stock?.kind === "over-limit",
      description: stock?.kind === "over-limit" ? stock.reason : undefined,
    },
    {
      label: "Retener",
      icon: LockIcon,
      visible: retencionAction === "retener",
      onSelect: onRetener,
    },
    {
      label: "Liberar",
      icon: CheckCircleIcon,
      visible: retencionAction === "liberar",
      onSelect: onLiberar,
    },
    {
      label: "Cancelar pedido",
      icon: BanIcon,
      visible: canCancel,
      onSelect: onCancel,
      destructive: true,
      separatorBefore: true,
    },
  ];

  return (
    <ActionMenu
      items={items}
      ariaLabel="Más acciones"
      trigger={
        <Button
          ref={triggerRef}
          type="button"
          variant="secondary"
          size="icon"
          aria-label="Más acciones"
          title="Más acciones"
        >
          <DotsVerticalIcon className="w-5 h-5" aria-hidden="true" />
        </Button>
      }
    />
  );
}
