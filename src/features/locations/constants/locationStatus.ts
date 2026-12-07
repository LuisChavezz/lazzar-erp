import type { StatusBadgeConfigEntry } from "@/src/components/StatusBadge";
import type { LocationStatus, LocationType } from "../interfaces/location.interface";

/** Colores por estatus de una ubicación (`EstatusUbicacion`, con sus etiquetas). */
export const LOCATION_STATUS_CONFIG: Record<LocationStatus, StatusBadgeConfigEntry> = {
  ACTIVO: {
    label: "Activo",
    cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400",
    dot: "bg-emerald-500",
  },
  INACTIVO: {
    label: "Inactivo",
    cls: "bg-slate-100 text-slate-600 dark:bg-slate-500/20 dark:text-slate-400",
    dot: "bg-slate-400",
  },
  BLOQUEADO: {
    label: "Bloqueado",
    cls: "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-400",
    dot: "bg-rose-500",
  },
};

/** Etiquetas de `TipoUbicacion` (las del backend). */
export const LOCATION_TYPE_LABELS: Record<LocationType, string> = {
  INVENTARIO: "Inventario",
  RECIBO: "Recibo",
  PICKING: "Picking",
  RESERVA: "Reserva",
  STAGING: "Staging",
  EMBARQUE: "Embarque",
  CUARENTENA: "Cuarentena",
  DEVOLUCION: "Devolución",
};
