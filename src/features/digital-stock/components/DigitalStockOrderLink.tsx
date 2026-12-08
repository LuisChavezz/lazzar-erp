"use client";

import Link from "next/link";
import { useId } from "react";
import { Button } from "@/src/components/Button";
import { BanIcon, InventariosIcon } from "@/src/components/Icons";
import { useRouteAccess } from "@/src/hooks/useRouteAccess";
import type { DigitalStockModule } from "../constants/digitalStockTable";
import { MAX_VARIANTES_POR_PETICION } from "../utils/digitalStockByVariants";
import {
  buildDigitalStockOrderLink,
  pickDigitalStockRoute,
} from "../utils/digitalStockOrderLink";

interface DigitalStockOrderLinkProps {
  /** Variantes de las tallas del pedido; `null` (muestras, sin SKU) se ignoran. */
  variantIds: readonly (number | null | undefined)[];
  /** Sucursal del pedido: la pantalla abre filtrada a ella. */
  sucursalId: number | null | undefined;
  /** Pantalla preferida (la del módulo desde el que se llegó); si no, la otra. */
  preferredModule: DigitalStockModule;
}

/**
 * "Ver stock digital" de un pedido (EC-1069, existencias por orden): abre la
 * pantalla de stock digital con solo los SKUs del pedido y su sucursal.
 *
 * Solo se ofrece a quien puede abrir alguna de las dos pantallas (la regla del
 * proxy, `useRouteAccess`); mientras la sesión carga no se pinta, como las
 * demás acciones de la cabecera. Con más SKUs de los que el backend acepta en
 * una consulta (200) se pinta deshabilitado con el motivo en TEXTO visible al
 * lado (un `title` en un botón deshabilitado no se ve en Firefox), en vez de
 * abrir el pedido a medias.
 */
export function DigitalStockOrderLink({
  variantIds,
  sucursalId,
  preferredModule,
}: DigitalStockOrderLinkProps) {
  const { isPending, canOpen } = useRouteAccess();
  const reasonId = useId();
  if (isPending) return null;
  const route = pickDigitalStockRoute(canOpen, preferredModule);
  if (route === null) return null;
  const link = buildDigitalStockOrderLink({ route, variantIds, sucursalId });
  if (link.kind === "none") return null;

  const content = (
    <>
      <InventariosIcon className="w-4 h-4" aria-hidden="true" />
      Ver stock digital
    </>
  );

  if (link.kind === "over-limit") {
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
          <span>
            {link.count.toLocaleString("es-MX")} SKUs: el stock digital consulta hasta{" "}
            {MAX_VARIANTES_POR_PETICION} a la vez.
          </span>
        </span>
      </span>
    );
  }

  return (
    <Button asChild variant="secondary">
      <Link
        href={link.href}
        title="Existencias, comprometido y entradas de los SKUs de este pedido en su sucursal"
      >
        {content}
      </Link>
    </Button>
  );
}
