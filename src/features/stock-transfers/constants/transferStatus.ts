import type { StatusBadgeConfigEntry } from "@/src/components/StatusBadge";

/**
 * Colores por estatus de un traspaso: los cinco de
 * `Transferencia.TransferenciaStatus` (nucleo-erp, `wms/models.py`), con sus
 * mismas etiquetas. El backend fija `"COMPLETADA"` al crear (ver `Transferencia`
 * en `stock-transfer.interface.ts`); `revertir/` deja la original `CANCELADA`
 * (EC-945), en rose como los demás documentos cancelados. El PDF marca
 * `CANCELADA` y `FALLIDA` (EC-858).
 * `StatusBadge` degrada a su estilo gris ante un valor fuera de esta lista.
 */
export const TRANSFER_STATUS_CONFIG: Record<string, StatusBadgeConfigEntry> = {
  PENDIENTE: {
    label: "Pendiente",
    cls: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400",
    dot: "bg-amber-500",
  },
  EN_PROCESO: {
    label: "En proceso",
    cls: "bg-lime-50 text-lime-700 dark:bg-lime-500/10 dark:text-lime-400",
    dot: "bg-lime-500",
  },
  COMPLETADA: {
    label: "Completada",
    cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400",
    dot: "bg-emerald-500",
  },
  CANCELADA: {
    label: "Cancelada",
    cls: "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-400",
    dot: "bg-rose-500",
  },
  FALLIDA: {
    label: "Fallida",
    cls: "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400",
    dot: "bg-red-500",
  },
};
