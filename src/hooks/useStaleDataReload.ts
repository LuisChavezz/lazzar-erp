import { useState } from "react";
import {
  isReloadBlocking,
  resolveReloadState,
  type StaleDataReload,
} from "@/src/utils/staleDataReload";

/** Lo mínimo del `refetch` de TanStack Query que la recarga necesita. */
type ReloadRefetch = () => Promise<{ isSuccess: boolean; dataUpdatedAt: number }>;

/**
 * Recarga tras un rechazo por datos viejos (ver `staleDataReload`), compartida
 * por los Pasos 2 de surtido, empaque, envío y factura.
 *
 * - `reload()` relee los datos. Mientras viaja (`"updating"`) o si falla
 *   (`"failed"`), `isBlocking` impide registrar: el aviso no dice que los datos
 *   se actualizaron hasta que de verdad llega una lectura posterior
 *   (`"updated"`). Lo capturado no se toca.
 * - `clear()` quita el aviso (otro error del envío, cambio de documento, o el
 *   usuario lo descarta una vez actualizado).
 *
 * `dataUpdatedAt` es el de la consulta que se relee: cualquier lectura exitosa
 * posterior a la petición cuenta, también la que TanStack hace al reconectar.
 */
export function useStaleDataReload(refetch: ReloadRefetch, dataUpdatedAt: number) {
  const [reload, setReload] = useState<StaleDataReload | null>(null);
  const reloadState = resolveReloadState(reload, dataUpdatedAt);

  const reloadData = async () => {
    const since = Date.now();
    setReload({ since, failed: false });
    const result = await refetch();
    // Si salió bien, `resolveReloadState` lo sabe por `dataUpdatedAt`.
    if (result.isSuccess && result.dataUpdatedAt >= since) return;
    setReload((current) => (current?.since === since ? { since, failed: true } : current));
  };

  return {
    reloadState,
    isBlocking: isReloadBlocking(reloadState),
    reload: reloadData,
    clear: () => setReload(null),
  };
}
