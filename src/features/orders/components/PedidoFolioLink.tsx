"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { ACTIONABLE_TEXT_CLASS } from "@/src/components/folioStyles";
import { useRouteAccess } from "@/src/hooks/useRouteAccess";
import {
  pedidoDetailHref,
  pedidoDetailPath,
  type PedidoDetailOrigin,
} from "../constants/pedidoDetailOrigins";

interface PedidoFolioLinkProps {
  /** PK del pedido. Siempre presente en las filas que usan este enlace. */
  pedidoId: number;
  /** `Pedido.folio` es nullable en el backend: sin folio se muestra "—". */
  folio: string | null;
  /** Origen para el "Volver" del detalle (llave de `BACK_TARGETS`). */
  from: PedidoDetailOrigin;
  /**
   * Tipografía (mono, tamaño, peso), SIN color: con acceso el color es el de
   * texto accionable (`ACTIONABLE_TEXT_CLASS`); sin él, el del contenedor o el
   * de `plainClassName`. El proyecto no tiene tailwind-merge: un color aquí
   * competiría con el azul.
   */
  className?: string;
  /** Color del texto plano (sin acceso o mientras carga la sesión). */
  plainClassName?: string;
  /** Adorno tras el folio (p. ej. el chevron de Compras); solo con enlace. */
  children?: ReactNode;
  /**
   * Parámetros extra que el origen necesita para su "Volver" (p. ej. `factura`
   * del origen `invoice`). Opcional: sin él la URL es la de siempre.
   */
  query?: Record<string, string>;
}

/**
 * Folio de pedido que enlaza al detalle 360° (`/orders/[id]`), en azul
 * (EC-1071), solo si el usuario puede abrir `/orders/{id}` (`useRouteAccess`,
 * la regla del proxy): varias pantallas que lo pintan (Recepciones, Clientes,
 * Finanzas) se abren con permisos que `/orders` no acepta. Sin acceso es texto
 * plano; mientras la sesión carga, atenuado y `aria-busy`.
 *
 * Con acceso es un `<Link>` real (no un botón con `router.push`) para que clic
 * central / Ctrl+clic abran pestaña nueva y las columnas no necesiten el
 * router. Sin folio sigue siendo clicable ("—") mientras exista el id: es la
 * única entrada al detalle en varias tablas.
 */
export function PedidoFolioLink({
  pedidoId,
  folio,
  from,
  className = "font-mono text-sm",
  plainClassName = "",
  children,
  query,
}: PedidoFolioLinkProps) {
  const { isPending, canOpen } = useRouteAccess();
  const text = folio || "—";
  const plain = `${className} ${plainClassName}`.trim();
  if (isPending) {
    return (
      <span className={`${plain} animate-pulse`.trim()} aria-busy="true">
        {text}
      </span>
    );
  }
  if (!canOpen(pedidoDetailPath(pedidoId))) {
    return <span className={plain || undefined}>{text}</span>;
  }
  return (
    <Link
      href={pedidoDetailHref(pedidoId, from, query)}
      title="Ver detalle del pedido"
      className={`${className} ${ACTIONABLE_TEXT_CLASS}`.trim()}
    >
      {text}
      {children}
    </Link>
  );
}
