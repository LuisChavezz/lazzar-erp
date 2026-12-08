import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { GOOGLE_STATUS_KEY } from "./useGoogleStatus";

/** Errores `reconnect_required` que ya invalidaron el estado (uno por fallo, aunque se remonte). */
const syncedErrors = new WeakSet<object>();

/**
 * Cuando llega un `reconnect_required` (`reconnectError`, nucleo-erp#1773),
 * invalida el estado de conexión (`oauth/status`) para que Configuración y el
 * menú del encabezado se pongan al día con lo que diga el backend. El front no
 * deduce un estado propio: hoy `oauth/status` sigue respondiendo
 * `connected: true` mientras haya un `access_token` guardado, aunque Google lo
 * haya revocado (issue abierto en nucleo-erp).
 *
 * Una vez por fallo: el mismo error visto por otro montaje (el panel de
 * próximos eventos se monta dos veces en el calendario) no vuelve a invalidar,
 * y `cancelRefetch: false` suma la invalidación a una petición ya en curso.
 */
export const useSyncGoogleStatusOnReconnect = (reconnectError: unknown) => {
  const queryClient = useQueryClient();
  useEffect(() => {
    if (typeof reconnectError !== "object" || reconnectError === null) return;
    if (syncedErrors.has(reconnectError)) return;
    syncedErrors.add(reconnectError);
    void queryClient.invalidateQueries({ queryKey: GOOGLE_STATUS_KEY }, { cancelRefetch: false });
  }, [queryClient, reconnectError]);
};
