import { useQueryClient } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { isPickingUnavailableError } from "../utils/packingUnavailable";
import { getPackingOnboarding } from "../services/actions";
import type { PackingOnboardingData } from "../interfaces/packing-onboarding.interface";
import { dropRejectedPicking } from "./usePickingSelector";

/**
 * Lo del surtido elegido para el Paso 2 de packing
 * (`GET /wms/packings/onboarding/?picking=&vista=detalle`): el picking y el
 * pendiente real por empacar de sus líneas, sin la lista de candidatos (el
 * Paso 1 busca en `pickings/selector/`, ver `usePickingSelector`). Sin
 * `pickingId` no consulta.
 *
 * DESVIACIÓN DELIBERADA de los defaults de caché del proyecto (staleTime
 * 15min): el pendiente por línea puede reducirse entre que se carga el
 * formulario y se envía (otro operador empaca la misma línea desde otra
 * pestaña). Se fuerza `staleTime: 0` + `refetchOnMount: "always"` (cada vez
 * que se entra al Paso 2 se recargan pendientes frescos) y un `gcTime` corto.
 * Ante los errores de "ya no tiene pendiente"/"excede lo pendiente" el Paso 2
 * dispara además un `refetch()` manual (ver `usePackingStep2Form`). Mismo
 * patrón que `usePickingOnboardingDetail`.
 *
 * Una recarga fallida conserva los datos (y con ellos la captura del Paso 2).
 * La excepción es el 400 de `picking`: el surtido elegido ya no se puede
 * empacar, así que se expone en `isUnavailable` y se quita enseguida del
 * selector en caché, que todavía lo ofrece (`dropRejectedPicking`).
 */
export const usePackingOnboarding = (
  pickingId?: number | null,
  /** `silent`: sin toast de refetch fallido (p. ej. durante la recarga tras datos viejos). */
  { silent = false }: { silent?: boolean } = {},
) => {
  const normalizedPickingId = pickingId && pickingId > 0 ? pickingId : null;

  const queryClient = useQueryClient();

  const query = useGuardedQuery<PackingOnboardingData>(
    {
      queryKey: ["packing-onboarding", normalizedPickingId],
      queryFn: async () => {
        try {
          return await getPackingOnboarding(normalizedPickingId ?? 0);
        } catch (error) {
          if (normalizedPickingId !== null && isPickingUnavailableError(error)) {
            // Antes de releer: si la relectura tarda o falla, el Paso 1 tampoco
            // debe ofrecer el surtido que el backend acaba de rechazar.
            dropRejectedPicking(queryClient, normalizedPickingId);
          }
          throw error;
        }
      },
      enabled: normalizedPickingId !== null,
      staleTime: 0,
      gcTime: 30_000,
      refetchOnMount: "always",
    },
    {
      toastId: "packing-onboarding-picking-refetch-error",
      isDefinitiveError: isPickingUnavailableError,
      silent,
    },
  );

  return {
    data: query.data,
    dataUpdatedAt: query.dataUpdatedAt,
    isLoading: query.isLoading,
    isInitialError: query.isInitialError,
    isUnavailable: query.isDefinitiveError,
    refetch: query.refetch,
  };
};
