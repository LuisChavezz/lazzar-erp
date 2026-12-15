import type { StatusBadgeConfigEntry } from "@/src/components/StatusBadge";

/**
 * Estado del CFDI de egreso de una nota de crédito, para la columna «CFDI» del
 * listado y su filtro. Desde nucleo-erp#1885 `cancelar/` cancela el CFDI ante el
 * SAT, así que tiene los mismos estados de cancelación que la factura
 * (`InvoiceCfdiState`), con los mismos rótulos.
 */
export type CreditNoteCfdiState =
  | "timbrado_pendiente"
  | "sin_timbrar"
  | "cancelado_sat"
  | "cancelacion_solicitada"
  | "timbrada";

/**
 * Precedencia, como `getInvoiceCfdiState`: sin UUID y con `cfdi_pendiente` →
 * timbrado sin confirmar; sin UUID → sin timbrar; con UUID y `cfdi_cancelado` →
 * cancelado ante el SAT; con UUID y `cfdi_cancelacion_solicitada` → cancelación
 * solicitada; con UUID → timbrada. Vale para cualquier `estatus` (una nota
 * `Cancelada` puede conservar su CFDI vigente).
 */
export const getCreditNoteCfdiState = (nota: {
  cfdi_uuid?: string | null;
  cfdi_pendiente?: boolean;
  cfdi_cancelado?: boolean;
  cfdi_cancelacion_solicitada?: boolean;
}): CreditNoteCfdiState => {
  if (!nota.cfdi_uuid) return nota.cfdi_pendiente === true ? "timbrado_pendiente" : "sin_timbrar";
  if (nota.cfdi_cancelado === true) return "cancelado_sat";
  if (nota.cfdi_cancelacion_solicitada === true) return "cancelacion_solicitada";
  return "timbrada";
};

/** Rótulo y colores de cada estado: los mismos que la columna «CFDI» de facturas. */
export const CREDIT_NOTE_CFDI_STATE_CONFIG: Record<CreditNoteCfdiState, StatusBadgeConfigEntry> = {
  timbrada: {
    label: "Timbrada",
    cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400",
    dot: "bg-emerald-500",
  },
  sin_timbrar: {
    label: "Sin timbrar",
    cls: "bg-slate-100 text-slate-600 dark:bg-slate-500/15 dark:text-slate-300",
    dot: "bg-slate-400",
  },
  timbrado_pendiente: {
    label: "Timbrado pendiente",
    cls: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400",
    dot: "bg-amber-500",
  },
  // Hues libres en la fila de la nota (su estatus usa slate, amber y rose).
  cancelacion_solicitada: {
    label: "Cancelación solicitada",
    cls: "bg-fuchsia-50 text-fuchsia-700 dark:bg-fuchsia-500/10 dark:text-fuchsia-400",
    dot: "bg-fuchsia-500",
  },
  // Naranja y no rojo: el estatus `Cancelada` de la misma fila ya usa rose, y
  // rojo y rose se leen como el mismo tono.
  cancelado_sat: {
    label: "Cancelado ante el SAT",
    cls: "bg-orange-50 text-orange-700 dark:bg-orange-500/10 dark:text-orange-400",
    dot: "bg-orange-500",
  },
};

/** Rótulo del estado del CFDI de una nota. */
export const getCreditNoteCfdiStateLabel = (
  nota: Parameters<typeof getCreditNoteCfdiState>[0],
): string => CREDIT_NOTE_CFDI_STATE_CONFIG[getCreditNoteCfdiState(nota)].label ?? "";
