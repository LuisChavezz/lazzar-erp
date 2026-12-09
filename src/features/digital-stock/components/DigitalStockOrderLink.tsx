"use client";

import Link from "next/link";
import { useId } from "react";
import { Button } from "@/src/components/Button";
import { BanIcon, InventariosIcon } from "@/src/components/Icons";
import {
  useDigitalStockOrderLink,
  type DigitalStockOrderLinkInput,
} from "../hooks/useDigitalStockOrderLink";

const DIGITAL_STOCK_ORDER_LINK_TITLE =
  "Existencias, comprometido y entradas de los SKUs de este pedido en su sucursal";

/**
 * "Ver stock digital" de un pedido (EC-1069, existencias por orden): abre la
 * pantalla de stock digital con solo los SKUs del pedido y su sucursal.
 *
 * Solo se ofrece a quien puede abrir alguna de las dos pantallas (la regla del
 * proxy, `useRouteAccess`); mientras la sesión carga no se pinta, como las
 * demás acciones de la cabecera. Con más SKUs de los que el backend acepta en
 * una consulta (200) se pinta deshabilitado con el motivo en TEXTO visible al
 * lado (un `title` en un botón deshabilitado no se ve en Firefox), en vez de
 * abrir el pedido a medias. La regla vive en `useDigitalStockOrderLink`, que
 * también usa el menú "Más acciones" del detalle de pedido.
 */
export function DigitalStockOrderLink(props: DigitalStockOrderLinkInput) {
  const action = useDigitalStockOrderLink(props);
  const reasonId = useId();
  if (action === null) return null;

  const content = (
    <>
      <InventariosIcon className="w-4 h-4" aria-hidden="true" />
      Ver stock digital
    </>
  );

  if (action.kind === "over-limit") {
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" disabled aria-describedby={reasonId}>
          {content}
        </Button>
        <span
          id={reasonId}
          className="flex items-start gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300"
        >
          <BanIcon className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{action.reason}</span>
        </span>
      </span>
    );
  }

  return (
    <Button asChild variant="secondary">
      <Link href={action.href} title={DIGITAL_STOCK_ORDER_LINK_TITLE}>
        {content}
      </Link>
    </Button>
  );
}
