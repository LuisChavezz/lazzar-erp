import type { StatusBadgeConfigEntry } from "@/src/components/StatusBadge";
import type { PackingEstado } from "../interfaces/packing.interface";

/**
 * Colores por estatus de un packing. Hoy el backend solo asigna
 * `"PENDIENTE"` (ver `Packing.estado` en `packing.interface.ts`) — los otros
 * tres existen en el modelo pero nada los asigna todavía (no hay endpoint de
 * transición). Se cubren los 4 desde ahora para que un cambio futuro de
 * backend que empiece a usarlos no requiera tocar el frontend.
 */
export const PACKING_STATUS_CONFIG: Record<PackingEstado, StatusBadgeConfigEntry> = {
  // nucleo-erp#1615: el envío mueve el estado. PENDIENTE = empacado, sin enviar.
  PENDIENTE: {
    label: "Por enviar",
    cls: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400",
    dot: "bg-amber-500",
  },
  ENVIADO_PARCIAL: {
    label: "Enviado parcial",
    cls: "bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-400",
    dot: "bg-violet-500",
  },
  ENVIADO: {
    label: "Enviado",
    cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400",
    dot: "bg-emerald-500",
  },
  EN_PROCESO: {
    label: "En proceso",
    cls: "bg-lime-50 text-lime-700 dark:bg-lime-500/10 dark:text-lime-400",
    dot: "bg-lime-500",
  },
  COMPLETADO: {
    label: "Completado",
    cls: "bg-slate-50 text-slate-700 dark:bg-slate-500/10 dark:text-slate-400",
    dot: "bg-slate-500",
  },
  CANCELADO: {
    label: "Cancelado",
    cls: "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-400",
    dot: "bg-rose-500",
  },
};
