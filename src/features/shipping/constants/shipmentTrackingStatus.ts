import type { StatusBadgeConfigEntry } from "@/src/components/StatusBadge";
import type { ShipmentTrackingEstatus } from "../interfaces/shipment-tracking.interface";

/**
 * Colores del estatus de una guía en la paquetería (EC-1125). Sin etiqueta: la
 * pone `estatus_display` del backend (`trackingStatusBadgeConfig`). Entregado
 * en lime, como el envío entregado (`SHIPMENT_STATUS_CONFIG`); incidencia en
 * rose (negativo); amber solo para lo que espera (sin consultar). Un tono por
 * valor y nunca sky/blue/indigo/cyan, reservados al texto accionable.
 */
export const SHIPMENT_TRACKING_STATUS_CONFIG: Record<ShipmentTrackingEstatus, StatusBadgeConfigEntry> = {
  PREPARACION: {
    cls: "bg-fuchsia-50 text-fuchsia-700 dark:bg-fuchsia-500/10 dark:text-fuchsia-400",
    dot: "bg-fuchsia-500",
  },
  EN_TRANSITO: {
    cls: "bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-400",
    dot: "bg-violet-500",
  },
  ENTREGADO: {
    cls: "bg-lime-50 text-lime-700 dark:bg-lime-500/10 dark:text-lime-400",
    dot: "bg-lime-500",
  },
  INCIDENCIA: {
    cls: "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-400",
    dot: "bg-rose-500",
  },
  DESCONOCIDO: {
    cls: "bg-slate-50 text-slate-700 dark:bg-slate-500/10 dark:text-slate-300",
    dot: "bg-slate-400",
  },
  NO_ENCONTRADA: {
    cls: "bg-orange-50 text-orange-700 dark:bg-orange-500/10 dark:text-orange-400",
    dot: "bg-orange-500",
  },
  SIN_CONSULTAR: {
    cls: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400",
    dot: "bg-amber-500",
  },
};

/** Un estatus que el backend agregue después y aún no conocemos: neutro. */
export const SHIPMENT_TRACKING_STATUS_FALLBACK: StatusBadgeConfigEntry = SHIPMENT_TRACKING_STATUS_CONFIG.DESCONOCIDO;
