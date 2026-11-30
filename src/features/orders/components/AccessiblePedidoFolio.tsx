"use client";

import type { ComponentProps } from "react";
import { useRouteAccess } from "@/src/hooks/useRouteAccess";
import { pedidoDetailPath } from "../constants/pedidoDetailOrigins";
import { PedidoFolioLink } from "./PedidoFolioLink";

type AccessiblePedidoFolioProps = Pick<
  ComponentProps<typeof PedidoFolioLink>,
  "pedidoId" | "folio" | "from" | "query" | "tone"
> & {
  /** Clase del enlace. */
  className: string;
  /** Clase del texto sin enlace. */
  textClassName: string;
};

/**
 * Folio de pedido con la MISMA regla que `AccessibleLink`: solo es enlace si el
 * usuario puede abrir `/orders/{id}` (`useRouteAccess`, la regla del proxy). Sin
 * acceso se pinta como texto, para no ofrecer una ruta que acabaría en "sin
 * acceso"; mientras la sesión carga, atenuado. Con acceso es el
 * `PedidoFolioLink` de siempre (con su origen de "Volver", y los parámetros
 * extra que ese origen necesite en `query`).
 *
 * Es para listados y detalles que se abren con permisos que `/orders` no
 * acepta, como los de Finanzas. `PedidoFolioLink` no cambia para el resto de la
 * app.
 */
export function AccessiblePedidoFolio({
  pedidoId,
  folio,
  from,
  query,
  tone = "accent",
  className,
  textClassName,
}: AccessiblePedidoFolioProps) {
  const { isPending, canOpen } = useRouteAccess();
  const text = folio || "—";
  if (isPending) {
    return (
      <span className={`${textClassName} animate-pulse`} aria-busy="true">
        {text}
      </span>
    );
  }
  if (!canOpen(pedidoDetailPath(pedidoId))) {
    return <span className={textClassName}>{text}</span>;
  }
  return (
    <PedidoFolioLink
      pedidoId={pedidoId}
      folio={folio}
      from={from}
      query={query}
      tone={tone}
      className={className}
    />
  );
}
