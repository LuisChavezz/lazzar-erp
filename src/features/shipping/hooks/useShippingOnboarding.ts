import { useQueryClient } from "@tanstack/react-query";
import { AxiosError } from "axios";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { firstDrfMessage } from "@/src/utils/firstDrfMessage";
import { readableTextBody, requestFailureMessage } from "@/src/utils/requestFailureMessage";
import { getShippingOnboarding } from "../services/actions";
import type { ShipmentOnboardingData } from "../interfaces/shipping-onboarding.interface";
import { dropRejectedPacking } from "./usePackingSelector";

/**
 * ¿El onboarding rechazó el embarque elegido (400 con la clave `packing`)? Ya no
 * se puede enviar: salió completo, se canceló o se perdió el acceso; el backend
 * responde lo mismo en todos los casos.
 */
export const isPackingUnavailableError = (error: unknown): boolean => {
  if (!(error instanceof AxiosError) || error.response?.status !== 400) return false;
  const data: unknown = error.response.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) return false;
  return firstDrfMessage((data as Record<string, unknown>).packing) !== undefined;
};

/**
 * Lo del embarque elegido (`GET /wms/despachos/onboarding/?packing=&vista=detalle`):
 * el packing, la elegibilidad de despacho por línea (`ya_despachado` /
 * `disponible_para_despacho`), los envíos, el resumen del embarque y los
 * choferes, sin la lista de candidatos (el selector busca en
 * `packings/selector/`, ver `usePackingSelector`). Sin `packingId` no consulta.
 *
 * DESVIACIÓN DELIBERADA de los defaults de caché del proyecto (staleTime
 * 15min): `ya_despachado` es una bandera irreversible que otro operador puede
 * activar desde otra pestaña entre que se carga el formulario y se envía. Se
 * fuerza `staleTime: 0` + `refetchOnMount: "always"` y un `gcTime` corto. Ante
 * el error de "ya fue despachado" el formulario dispara además un `refetch()`
 * manual (ver `useShippingForm`). Mismo patrón que `usePackingOnboarding` /
 * `usePickingOnboardingDetail`.
 *
 * Una recarga fallida (red, 5xx) CONSERVA lo cargado y avisa por toast
 * (`useGuardedQuery`); `isInitialError` solo es `true` si nunca cargó. La
 * excepción es el 400 de `packing` (`isPackingUnavailableError`): ese embarque
 * ya no se puede enviar, así que no se reintenta, no se conservan sus líneas,
 * se quita enseguida del selector en caché (`dropRejectedPacking`) y se expone
 * aparte en `isUnavailable`, con el mensaje del backend en
 * `unavailableMessage` ("Reintentar" no ayuda: hay que elegir otro).
 *
 * El id se normaliza a `null` cuando no es un entero positivo: un `?packing`
 * inválido es un 400 del backend.
 */
export const useShippingOnboarding = (
  packingId?: number | null,
  /** `silent`: sin toast de refetch fallido (p. ej. durante la recarga tras datos viejos). */
  { silent = false }: { silent?: boolean } = {},
) => {
  const normalizedPackingId =
    typeof packingId === "number" && Number.isInteger(packingId) && packingId > 0
      ? packingId
      : null;
  const queryClient = useQueryClient();
  const queryKey = ["shipping-onboarding", normalizedPackingId] as const;

  const query = useGuardedQuery<ShipmentOnboardingData>(
    {
      queryKey,
      queryFn: async () => {
        try {
          return await getShippingOnboarding(normalizedPackingId ?? 0);
        } catch (error) {
          if (normalizedPackingId !== null && isPackingUnavailableError(error)) {
            dropRejectedPacking(queryClient, normalizedPackingId);
          }
          throw error;
        }
      },
      enabled: normalizedPackingId !== null,
      staleTime: 0,
      gcTime: 30_000,
      refetchOnMount: "always",
    },
    {
      toastId: "shipping-onboarding-packing-refetch-error",
      isDefinitiveError: isPackingUnavailableError,
      silent,
    },
  );

  // Con un error definitivo `useGuardedQuery` no expone el error (`error` es
  // `null`): el mensaje del backend se lee del estado de la consulta.
  const unavailableMessage = query.isDefinitiveError
    ? shippingOnboardingErrorMessage(queryClient.getQueryState(queryKey)?.error)
    : null;

  return {
    data: query.data,
    /** Última respuesta exitosa: la recarga tras datos viejos la compara. */
    dataUpdatedAt: query.dataUpdatedAt,
    isLoading: query.isLoading,
    isInitialError: query.isInitialError,
    isUnavailable: query.isDefinitiveError,
    unavailableMessage,
    error: query.error,
    refetch: query.refetch,
    isFetching: query.isFetching,
  };
};

/**
 * Mensaje a mostrar cuando falla la carga del onboarding con alcance a un
 * packing.
 *
 * No se usa `extractErrorMessage` (lee `{ error: string }`) porque este
 * endpoint rechaza con `{"packing": "Packing no encontrado o sin acceso."}` —
 * y con `400`, no `404`, tanto para un id inexistente como para uno fuera del
 * alcance del usuario. Sin este lector, el mensaje útil del backend se
 * perdería y solo se vería el texto de respaldo.
 *
 * Sin respuesta legible (red, timeout, 5xx con HTML) se dice eso en español
 * (`requestFailureMessage`), nunca "Network Error" ni la página del 500, y no
 * se sugiere que el embarque dejó de estar disponible (EC-1087).
 */
export function shippingOnboardingErrorMessage(error: unknown): string {
  const fallback =
    "Puede que el embarque ya no esté disponible o que no tengas acceso a él. Elige otro embarque o vuelve a intentarlo.";
  if (!(error instanceof AxiosError)) return fallback;
  const unreadable = requestFailureMessage(error);
  if (unreadable) return unreadable;

  const data = error.response?.data;
  if (typeof data === "string") return readableTextBody(data) ?? fallback;
  if (data && typeof data === "object") {
    const record = data as Record<string, unknown>;
    return firstDrfMessage(record.packing) ?? firstDrfMessage(record.detail) ?? fallback;
  }
  return fallback;
}
