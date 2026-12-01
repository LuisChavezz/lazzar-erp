"use client";

import { AccessibleLink } from "@/src/components/AccessibleLink";
import { invoiceDetailHref } from "@/src/features/invoicing/constants/invoiceDetailOrigins";
import { getPolizaOrigen, type PolizaOrigenSource } from "../utils/polizaLabels";

interface PolizaOrigenLabelProps {
  poliza: PolizaOrigenSource;
  /** Con el tipo de documento delante ("Factura F-00012"). */
  withType?: boolean;
  /** Clase del texto, enlace o no; el color lo pone este componente. */
  className?: string;
}

/**
 * Origen de una póliza (`getPolizaOrigen`): un enlace solo si es una factura que
 * se puede abrir; si no, texto. Lo comparten la lista y el detalle.
 *
 * Las facturas se limitan por sucursal y las pólizas no: un usuario puede ver la
 * póliza y que el enlace le diga que la factura no está disponible.
 */
export function PolizaOrigenLabel({ poliza, withType = false, className = "" }: PolizaOrigenLabelProps) {
  const { label, fullLabel, facturaId } = getPolizaOrigen(poliza);
  const text = withType ? fullLabel : label;
  const textClassName = `${className} text-slate-600 dark:text-slate-300`.trim();
  if (facturaId === null) {
    return (
      <span className={textClassName} title={fullLabel}>
        {text}
      </span>
    );
  }
  return (
    <AccessibleLink
      href={invoiceDetailHref(facturaId, "polizas")}
      title={`Ver detalle de la factura ${label}`}
      className={`${className} text-sky-600 dark:text-sky-400 hover:text-sky-700 dark:hover:text-sky-300 hover:underline transition-colors`.trim()}
      fallbackClassName={textClassName}
    >
      {text}
    </AccessibleLink>
  );
}
