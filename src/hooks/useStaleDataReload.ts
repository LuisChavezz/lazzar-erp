import { useState } from "react";
import {
  isReloadBlocking,
  resolveReloadState,
  type StaleDataReload,
} from "@/src/utils/staleDataReload";

/** Lo mínimo del `refetch` de TanStack Query que la recarga necesita. */
type ReloadRefetch = () => Promise<{ isSuccess: boolean; dataUpdatedAt: number }>;

/** La recarga pedida y si su propia lectura ya respondió bien. */
type ReloadEntry = StaleDataReload & { settled: boolean };

/**
 * Recarga tras un rechazo por datos viejos (ver `staleDataReload`), compartida
 * por los Pasos 2 de surtido, empaque, envío y factura. Va en DOS partes porque
 * la consulta de datos necesita saber, al llamarse, si debe callar su toast:
 *
 * 1. `useStaleDataReload()`, ANTES de la consulta: `silenceDataToast` es `true`
 *    mientras la recarga viaja o si falló. Ese fallo ya lo dice el aviso ámbar
 *    (`StaleDataReloadNotice`); el toast de `useGuardedQuery` lo repetiría.
 *    Pásalo como `silent` a la consulta. Fuera de una recarga, `false`.
 * 2. `track(refetch, dataUpdatedAt)`, DESPUÉS de la consulta:
 *    - `reload()` relee los datos. Mientras viaja (`"updating"`) o si falla
 *      (`"failed"`), `isBlocking` impide registrar: el aviso no dice que los
 *      datos se actualizaron hasta que de verdad llega una lectura posterior
 *      (`"updated"`). Lo capturado no se toca.
 *    - `clear()` quita el aviso (otro error del envío, cambio de documento, o
 *      el usuario lo descarta una vez actualizado).
 *
 * `dataUpdatedAt` es el de la consulta que se relee: cualquier lectura exitosa
 * posterior a la petición cuenta, también la que TanStack hace al reconectar.
 */
export function useStaleDataReload() {
  const [reload, setReload] = useState<ReloadEntry | null>(null);

  const track = (refetch: ReloadRefetch, dataUpdatedAt: number) => {
    const reloadState = resolveReloadState(reload, dataUpdatedAt);

    const reloadData = async () => {
      const since = Date.now();
      setReload({ since, failed: false, settled: false });
      const result = await refetch();
      // Si salió bien, `resolveReloadState` lo sabe por `dataUpdatedAt`; aquí
      // solo se marca para volver a dejar sonar el toast de la consulta.
      const ok = result.isSuccess && result.dataUpdatedAt >= since;
      setReload((current) =>
        current?.since === since ? { since, failed: !ok, settled: ok } : current,
      );
    };

    return {
      reloadState,
      isBlocking: isReloadBlocking(reloadState),
      reload: reloadData,
      clear: () => setReload(null),
    };
  };

  return {
    silenceDataToast: reload !== null && !reload.settled,
    track,
  };
}
