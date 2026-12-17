import { useSyncExternalStore } from "react";
import { useDefinitiveQueryError } from "@/src/hooks/useDefinitiveQueryError";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { shipmentTrackingQueryKey } from "../constants/shipmentQueryKeys";
import { getShipmentTracking } from "../services/actions";
import type { ShipmentTracking } from "../interfaces/shipment-tracking.interface";
import { SHIPMENT_TRACKING_QUERY_OPTIONS, trackingRefetchErrorMessage } from "../utils/shipmentTracking";
import { trackingCooldown } from "../utils/shipmentTrackingCooldown";

/**
 * Rastreo de UN envío en la paquetería (`GET /wms/despachos/{id}/rastreo/`,
 * EC-1125). Consulta aparte del detalle, para que una paquetería lenta nunca
 * retrase abrir el envío.
 *
 * `enabled`: el diálogo está abierto y el envío se rastrea (`canTrackShipment`).
 * `staleTime` de 6 s y sin reintento automático (`SHIPMENT_TRACKING_QUERY_OPTIONS`).
 * Cada petición arranca el enfriamiento del envío (`trackingCooldown`), que
 * deshabilita "Actualizar"/"Reintentar" aunque el diálogo se cierre y reabra.
 *
 * Un refetch fallido conserva lo mostrado y, en vez del toast genérico, expone
 * el motivo del backend en `refetchErrorMessage` (aviso dentro de la sección).
 */
export const useShipmentTracking = (id: number, enabled: boolean) => {
  const queryKey = shipmentTrackingQueryKey(id);
  const { data, dataUpdatedAt, errorUpdatedAt, isFetching, isInitialError, error, refetch } =
    useGuardedQuery<ShipmentTracking>(
      {
        queryKey,
        queryFn: () => {
          trackingCooldown.start(id);
          return getShipmentTracking(id);
        },
        enabled,
        ...SHIPMENT_TRACKING_QUERY_OPTIONS,
      },
      { toastId: "shipment-tracking-refetch-error", silent: true },
    );
  const refetchFailed = data !== undefined && errorUpdatedAt > dataUpdatedAt;
  // `useGuardedQuery` solo expone `error` en la carga inicial: el de la
  // relectura se lee de la caché (`errorUpdatedAt` identifica cada fallo).
  const cachedError = useDefinitiveQueryError(queryKey, refetchFailed, errorUpdatedAt);
  const refetchErrorMessage = trackingRefetchErrorMessage({
    hasData: data !== undefined,
    dataUpdatedAt,
    errorUpdatedAt,
    error: cachedError,
  });
  const coolingDown = useSyncExternalStore(
    trackingCooldown.subscribe,
    () => trackingCooldown.isCoolingDown(id),
    () => false,
  );

  return { tracking: data, isFetching, isInitialError, error, refetchErrorMessage, coolingDown, refetch };
};
