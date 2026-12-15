import type { StatusBadgeConfigEntry } from "@/src/components/StatusBadge";

/**
 * Estado del CFDI de una factura, UNO solo por factura, para la columna «CFDI»
 * del listado y su filtro. No es un estatus de la factura: los flags del CFDI
 * son independientes de `estatus` (timbrar no lo cambia y una `Cancelada`
 * puede conservar su CFDI vigente).
 */
export type InvoiceCfdiState =
  | "timbrado_pendiente"
  | "sin_timbrar"
  | "cancelado_sat"
  | "cancelacion_solicitada"
  | "timbrada";

/**
 * Estado del CFDI a partir de los flags del listado o del retrieve, con esta
 * precedencia (vale para cualquier `estatus`):
 *
 * 1. Sin UUID y con `cfdi_pendiente` → timbrado sin confirmar.
 * 2. Sin UUID → sin timbrar.
 * 3. Con UUID y `cfdi_cancelado` → cancelado ante el SAT.
 * 4. Con UUID y `cfdi_cancelacion_solicitada` → cancelación solicitada,
 *    pendiente de que el receptor la acepte.
 * 5. Con UUID → timbrada.
 *
 * El backend nunca deja `cfdi_cancelado` y `cfdi_cancelacion_solicitada` en
 * `true` a la vez (un `canceled` apaga la solicitud); la precedencia lo cubre
 * de todos modos.
 */
export const getInvoiceCfdiState = (invoice: {
  cfdi_uuid?: string | null;
  cfdi_pendiente?: boolean;
  cfdi_cancelado?: boolean;
  cfdi_cancelacion_solicitada?: boolean;
}): InvoiceCfdiState => {
  if (!invoice.cfdi_uuid) {
    return invoice.cfdi_pendiente === true ? "timbrado_pendiente" : "sin_timbrar";
  }
  if (invoice.cfdi_cancelado === true) return "cancelado_sat";
  if (invoice.cfdi_cancelacion_solicitada === true) return "cancelacion_solicitada";
  return "timbrada";
};

/** Rótulo y colores de cada estado: la celda, la búsqueda y el filtro usan el mismo texto. */
export const INVOICE_CFDI_STATE_CONFIG: Record<InvoiceCfdiState, StatusBadgeConfigEntry> = {
  timbrada: {
    label: "Timbrada",
    cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400",
    dot: "bg-emerald-500",
  },
  // Lima y no gris: el estatus `Borrador` de la misma fila (y `Cancelada` en la
  // fila de CxC, que usa este mapa) ya usa slate.
  sin_timbrar: {
    label: "Sin timbrar",
    cls: "bg-lime-50 text-lime-700 dark:bg-lime-500/10 dark:text-lime-400",
    dot: "bg-lime-500",
  },
  timbrado_pendiente: {
    label: "Timbrado pendiente",
    cls: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400",
    dot: "bg-amber-500",
  },
  cancelacion_solicitada: {
    label: "Cancelación solicitada",
    cls: "bg-fuchsia-50 text-fuchsia-700 dark:bg-fuchsia-500/10 dark:text-fuchsia-400",
    dot: "bg-fuchsia-500",
  },
  // Naranja y no rojo, como en notas de crédito (EC-1105): el estatus
  // `Cancelada` de la misma fila ya usa rojo.
  cancelado_sat: {
    label: "Cancelado ante el SAT",
    cls: "bg-orange-50 text-orange-700 dark:bg-orange-500/10 dark:text-orange-400",
    dot: "bg-orange-500",
  },
};

/** Rótulo del estado del CFDI de una factura. */
export const getInvoiceCfdiStateLabel = (
  invoice: Parameters<typeof getInvoiceCfdiState>[0],
): string => INVOICE_CFDI_STATE_CONFIG[getInvoiceCfdiState(invoice)].label ?? "";
