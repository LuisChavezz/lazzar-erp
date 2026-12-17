import { useEffect, useState } from "react";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { shipmentTrackingQueryKey } from "../constants/shipmentQueryKeys";
import { getShipmentTracking } from "../services/actions";
import type { ShipmentTracking } from "../interfaces/shipment-tracking.interface";
import { TRACKING_REFRESH_COOLDOWN_MS, trackingRefreshCooldownRemaining } from "../utils/shipmentTracking";

/**
 * Rastreo de UN envío en la paquetería (`GET /wms/despachos/{id}/rastreo/`,
 * EC-1125). Consulta aparte del detalle, para que una paquetería lenta nunca
 * retrase abrir el envío.
 *
 * `enabled`: el diálogo está abierto y el envío se rastrea (`canTrackShipment`).
 * `staleTime: 0`: cada apertura vuelve a pedirlo; el backend decide si consulta
 * a la paquetería (vigencia de 60 min, una guía por petición). Un 4xx no se
 * reintenta solo (`retryUnlessClientError`). Un refetch fallido conserva lo
 * mostrado (toast).
 */
export const useShipmentTracking = (id: number, enabled: boolean) => {
  const { data, isFetching, isInitialError, error, refetch } = useGuardedQuery<ShipmentTracking>(
    {
      queryKey: shipmentTrackingQueryKey(id),
      queryFn: () => getShipmentTracking(id),
      enabled,
      staleTime: 0,
      retry: retryUnlessClientError,
    },
    {
      toastId: "shipment-tracking-refetch-error",
      errorMessage: "No se pudo actualizar el rastreo. Se muestra la última consulta.",
    },
  );

  return { tracking: data, isFetching, isInitialError, error, refetch };
};

/**
 * Enfriamiento del botón "Actualizar" del rastreo: tras cada uso queda
 * deshabilitado `TRACKING_REFRESH_COOLDOWN_MS` (el backend separa sus llamadas
 * a la paquetería 5 s; antes respondería lo guardado sin consultar).
 */
export const useTrackingRefreshCooldown = () => {
  const [startedAt, setStartedAt] = useState<number | null>(null);

  useEffect(() => {
    if (startedAt === null) return;
    const id = setTimeout(
      () => setStartedAt(null),
      trackingRefreshCooldownRemaining(startedAt, Date.now(), TRACKING_REFRESH_COOLDOWN_MS),
    );
    return () => clearTimeout(id);
  }, [startedAt]);

  return { coolingDown: startedAt !== null, start: () => setStartedAt(Date.now()) };
};
