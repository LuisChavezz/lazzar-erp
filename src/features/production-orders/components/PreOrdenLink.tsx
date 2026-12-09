"use client";

import { FolioLink } from "@/src/components/FolioLink";
import type { ProductionOrderPreOrdenRef } from "../interfaces/production-order.interface";

/**
 * Enlace a la pre-orden de la que salió la OP ("Resurtido #41"). Pre-órdenes
 * exige `R-PRODUCCION` y la OP `R-PRODUCCION-OP`: quien solo tiene el segundo
 * ve la referencia como texto, no un enlace que acabaría en "sin acceso"
 * (EC-895).
 */
export const PreOrdenLink = ({ preOrden }: { preOrden: ProductionOrderPreOrdenRef }) => (
  <FolioLink
    href={`/manufacturing/pre-orders/${preOrden.id}`}
    title="Ver pre-orden"
    className="text-sm font-semibold"
    plainClassName="text-slate-700 dark:text-slate-200"
  >
    {preOrden.referencia || `Pre-orden #${preOrden.id}`}
  </FolioLink>
);
