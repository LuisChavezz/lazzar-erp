import type { StatusBadgeConfigEntry } from "@/src/components/StatusBadge";
import type { EtiquetaRFIDDetalleEstado, EtiquetaRFIDStatus } from "../interfaces/rfid-label.interface";

/**
 * Colores por estatus de un evento de impresión (`EtiquetaRFIDImpresion.status`).
 * Vocabulario real del backend — construido completo contra las 3 opciones
 * documentadas (`PENDIENTE`/`EXITO`/`FALLIDO`), no solo las que aparezcan hoy
 * en datos reales.
 */
export const RFID_LABEL_STATUS_CONFIG: Record<EtiquetaRFIDStatus, StatusBadgeConfigEntry> = {
  PENDIENTE: {
    label: "Pendiente",
    cls: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400",
    dot: "bg-amber-500",
  },
  EXITO: {
    label: "Éxito",
    cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400",
    dot: "bg-emerald-500",
  },
  FALLIDO: {
    label: "Fallido",
    cls: "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400",
    dot: "bg-red-500",
  },
};

/** Marca de una etiqueta cuyo reenvío no confirmó Browser Print. No es un estado
 *  del backend: vive en el diálogo, junto al badge de estado. */
export const RFID_TAG_UNCONFIRMED_CONFIG: Record<"SIN_CONFIRMAR", StatusBadgeConfigEntry> = {
  SIN_CONFIRMAR: {
    label: "Sin confirmar",
    cls: "bg-orange-50 text-orange-700 dark:bg-orange-500/10 dark:text-orange-400",
    dot: "bg-orange-500",
  },
};

/** Colores por estado de UNA etiqueta (`etiquetas[].estado`). `PENDIENTE` = se
 *  registró en una impresión que no terminó en `EXITO`; `LEIDO` = un lector la leyó. */
export const RFID_TAG_STATUS_CONFIG: Record<EtiquetaRFIDDetalleEstado, StatusBadgeConfigEntry> = {
  PENDIENTE: {
    label: "Pendiente",
    cls: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400",
    dot: "bg-amber-500",
  },
  IMPRESO: {
    label: "Impresa",
    cls: "bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-400",
    dot: "bg-violet-500",
  },
  LEIDO: {
    label: "Leída",
    cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400",
    dot: "bg-emerald-500",
  },
  CANCELADO: {
    label: "Cancelada",
    cls: "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400",
    dot: "bg-red-500",
  },
};
