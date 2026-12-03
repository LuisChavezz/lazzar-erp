/**
 * Recarga de los datos de un formulario después de que el backend rechazó un
 * envío por datos viejos (surtido, empaque, envío, factura). En `"updating"` y
 * `"failed"` no se puede registrar: lo capturado se compararía contra cifras
 * que el backend ya dijo que no valen.
 */
export type StaleDataReloadState = "idle" | "updating" | "updated" | "failed";

/** Recarga en curso o terminada; `null` si no hay ninguna que mostrar. */
export interface StaleDataReload {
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
  reload: StaleDataReload | null,
  dataUpdatedAt: number,
): StaleDataReloadState => {
  if (reload === null) return "idle";
  if (dataUpdatedAt >= reload.since) return "updated";
  return reload.failed ? "failed" : "updating";
};

export const isReloadBlocking = (state: StaleDataReloadState) =>
  state === "updating" || state === "failed";
