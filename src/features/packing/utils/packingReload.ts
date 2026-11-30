/**
 * Recarga de los pendientes después de que el backend rechazó un envío por
 * datos viejos. En `"updating"` y `"failed"` no se puede registrar.
 */
export type PackingReloadState = "idle" | "updating" | "updated" | "failed";

/** Recarga en curso o terminada; `null` si no hay ninguna que mostrar. */
export interface PackingReload {
  /** Cuándo se pidió: solo sirve una lectura posterior. */
  since: number;
  /** La recarga pedida falló. */
  failed: boolean;
}

/**
 * Cualquier lectura exitosa posterior sirve, no solo la que pidió el
 * formulario: al volver la conexión, TanStack Query relee por su cuenta.
 */
export const resolveReloadState = (
  reload: PackingReload | null,
  dataUpdatedAt: number,
): PackingReloadState => {
  if (reload === null) return "idle";
  if (dataUpdatedAt >= reload.since) return "updated";
  return reload.failed ? "failed" : "updating";
};

export const isReloadBlocking = (state: PackingReloadState) =>
  state === "updating" || state === "failed";
