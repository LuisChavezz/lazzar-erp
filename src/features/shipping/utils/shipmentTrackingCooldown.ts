import { TRACKING_REFRESH_COOLDOWN_MS } from "./shipmentTracking";

/** Temporizadores del entorno; inyectables para las pruebas unitarias. */
export interface TrackingCooldownTimers {
  setTimeout: (callback: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
}

export interface TrackingCooldownStore {
  /** Registra una petición de rastreo del envío: arranca (o reinicia) su enfriamiento. */
  start: (shipmentId: number) => void;
  isCoolingDown: (shipmentId: number) => boolean;
  subscribe: (listener: () => void) => () => void;
}

/**
 * Enfriamiento del rastreo POR ENVÍO, fuera de los componentes: sobrevive a
 * cerrar y reabrir el diálogo (la sección se desmonta). Cada petición a
 * `rastreo/` lo arranca; mientras dura, "Actualizar" y "Reintentar" quedan
 * deshabilitados. Store externo para `useSyncExternalStore`: el snapshot es un
 * booleano por id, estable entre lecturas.
 */
export const createTrackingCooldownStore = (
  timers: TrackingCooldownTimers,
  cooldownMs: number = TRACKING_REFRESH_COOLDOWN_MS,
): TrackingCooldownStore => {
  const active = new Map<number, unknown>();
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((listener) => listener());

  return {
    start: (shipmentId) => {
      const previous = active.get(shipmentId);
      if (previous !== undefined) timers.clearTimeout(previous);
      active.set(
        shipmentId,
        timers.setTimeout(() => {
          active.delete(shipmentId);
          notify();
        }, cooldownMs),
      );
      notify();
    },
    isCoolingDown: (shipmentId) => active.has(shipmentId),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};

/** El enfriamiento compartido de toda la app. */
export const trackingCooldown = createTrackingCooldownStore({
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
});
