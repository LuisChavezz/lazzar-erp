import { AxiosError } from "axios";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { firstDrfMessage } from "@/src/utils/firstDrfMessage";
import { getShippingOnboarding } from "../services/actions";
import type { ShipmentOnboardingData } from "../interfaces/shipping-onboarding.interface";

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
 * Onboarding de despacho (`GET /wms/despachos/onboarding/`).
 *
 * - `useShippingOnboarding()` / `useShippingOnboarding(null)` → solo el
 *   catálogo de packings candidatos, para el selector.
 * - `useShippingOnboarding(packingId)` → además el packing elegido y la
 *   elegibilidad de despacho por línea (`ya_despachado` /
 *   `disponible_para_despacho`), para la tabla de líneas.
 *
 * DESVIACIÓN DELIBERADA de los defaults de caché del proyecto (staleTime
 * 15min) — pero SOLO para la llamada con `packingId`: `ya_despachado` es una
 * bandera irreversible que otro operador puede activar desde otra pestaña
 * entre que se carga el formulario y se envía. Para esa llamada se fuerza
 * `staleTime: 0` + `refetchOnMount: "always"` y un `gcTime` corto. Ante el
 * error de "ya fue despachado" el formulario dispara además un `refetch()`
 * manual (ver `useShippingForm`). Mismo patrón que `usePackingOnboarding` /
 * `usePickingOnboarding`.
 *
 * La llamada SIN `packingId` (el catálogo) cambia con cada embarque que
 * registra cualquier usuario, y la invalidación tras el alta solo llega a la
 * pestaña que lo registró. Por eso se relee al abrir "Nuevo envío" si tiene más
 * de 10 s (`staleTime: 10_000`): la lista sale al instante de la caché y se
 * actualiza sola, sin repetir la petición en aperturas seguidas. Mismo criterio
 * que el catálogo de `usePickingOnboarding`.
 *
 * Una recarga fallida (red, 5xx) CONSERVA lo cargado, catálogo o líneas, y
 * avisa por toast (`useGuardedQuery`); `isInitialError` solo es `true` si nunca
 * cargó. La excepción es el 400 de `packing` (`isPackingUnavailableError`): ese
 * embarque ya no se puede enviar, así que no se reintenta, no se conservan sus
 * líneas y se expone aparte en `isUnavailable`.
 *
 * El id se normaliza a `null` cuando no es un entero positivo: con `null` la
 * llave y la petición son EXACTAMENTE las del catálogo, así que montar los
 * dos hooks a la vez (catálogo + alcance) mientras no hay packing elegido no
 * dispara dos peticiones, React Query las deduplica.
 */
export const useShippingOnboarding = (packingId?: number | null) => {
  const normalizedPackingId =
    typeof packingId === "number" && Number.isInteger(packingId) && packingId > 0
      ? packingId
      : null;
  const isPackingScoped = normalizedPackingId !== null;

  const query = useGuardedQuery<ShipmentOnboardingData>(
    {
      queryKey: ["shipping-onboarding", normalizedPackingId],
      queryFn: () => getShippingOnboarding(normalizedPackingId),
      ...(isPackingScoped
        ? { staleTime: 0, gcTime: 30_000, refetchOnMount: "always" as const }
        : { staleTime: 10_000, refetchOnMount: true }),
    },
    {
      toastId: isPackingScoped
        ? "shipping-onboarding-packing-refetch-error"
        : "shipping-onboarding-refetch-error",
      isDefinitiveError: isPackingScoped ? isPackingUnavailableError : undefined,
    },
  );

  return {
    data: query.data,
    isLoading: query.isLoading,
    isInitialError: query.isInitialError,
    isUnavailable: query.isDefinitiveError,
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
 */
export function shippingOnboardingErrorMessage(error: unknown): string {
  const fallback =
    "Puede que el embarque ya no esté disponible o que no tengas acceso a él. Elige otro embarque o vuelve a intentarlo.";
  if (!(error instanceof AxiosError)) return fallback;

  const data = error.response?.data;
  if (typeof data === "string" && data.trim().length > 0) return data;
  if (data && typeof data === "object") {
    const record = data as Record<string, unknown>;
    return firstDrfMessage(record.packing) ?? firstDrfMessage(record.detail) ?? fallback;
  }
  return fallback;
}
