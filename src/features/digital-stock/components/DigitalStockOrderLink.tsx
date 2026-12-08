"use client";

import Link from "next/link";
import { Button } from "@/src/components/Button";
import { InventariosIcon } from "@/src/components/Icons";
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
 * una consulta (200) se pinta deshabilitado y lo explica, en vez de abrir el
 * pedido a medias.
 */
export function DigitalStockOrderLink({
  variantIds,
  sucursalId,
  preferredModule,
}: DigitalStockOrderLinkProps) {
  const { isPending, canOpen } = useRouteAccess();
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
      <Button
        type="button"
        variant="secondary"
        disabled
        title={`El pedido tiene ${link.count.toLocaleString("es-MX")} SKUs y el stock digital consulta hasta ${MAX_VARIANTES_POR_PETICION} a la vez.`}
      >
        {content}
      </Button>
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
