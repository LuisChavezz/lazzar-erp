"use client";

import type { ComponentProps } from "react";
import { AccessibleLink } from "./AccessibleLink";
import { ACTIONABLE_TEXT_CLASS } from "./folioStyles";

type FolioLinkProps = Omit<ComponentProps<typeof AccessibleLink>, "className" | "fallbackClassName"> & {
  /**
   * Tipografía (mono, tamaño, peso, truncado, márgenes), SIN color: con acceso
   * el color es el de texto accionable y sin él, el del contenedor (o el de
   * `plainClassName`).
   */
  className?: string;
  /** Color del texto plano (sin acceso o mientras carga la sesión). */
  plainClassName?: string;
  /**
   * Tipografía del texto plano cuando difiere de la del enlace (p. ej. un
   * folio más chico sin acceso). Sin ella, la de `className`.
   */
  plainTypography?: string;
};

/**
 * Folio o nombre que enlaza a una página de detalle (EC-1071): un `next/link`
 * en azul (`ACTIONABLE_TEXT_CLASS`) solo si el usuario puede abrir la ruta
 * (`AccessibleLink`, la regla del proxy). Sin acceso, el mismo texto plano;
 * mientras la sesión carga, atenuado y `aria-busy`.
 *
 * Para cualquier enlace de texto a un detalle por ruta. Un folio que abre un
 * diálogo es un `FolioButton`; uno que abre el menú de la fila, un
 * `FolioActionMenu`; el de un pedido, `PedidoFolioLink`.
 */
export function FolioLink({
  className = "",
  plainClassName = "",
  plainTypography,
  ...props
}: FolioLinkProps) {
  const plain = `${plainTypography ?? className} ${plainClassName}`.trim();
  return (
    <AccessibleLink
      {...props}
      className={`${className} ${ACTIONABLE_TEXT_CLASS}`.trim()}
      fallbackClassName={plain || undefined}
    />
  );
}
