import { keepPreviousData } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { getReceiptOnboargingData } from "../services/actions";
import type { ReceiptOnboardingData } from "../interfaces/receipt-onboarding.interface";

/**
 * Llave del onboarding de Nueva Recepción para un término de búsqueda (`""` =
 * sin filtro). Todas cuelgan de `["receipt-onboarding-data"]`, el prefijo que
 * invalidan el alta, la cancelación, Calidad, las notificaciones y las OC.
 */
export const receiptOnboardingQueryKey = (q: string) => ["receipt-onboarding-data", q] as const;

/**
 * Órdenes recibibles del wizard de recepción (`GET /compras/recepciones/onboarding/`).
 *
 * `q` busca OC y OP en el servidor (EC-987) y DEBE llegar ya debounced: cada
 * valor es una petición. El paso 1 y el paso 2 usan el MISMO término (lo guarda
 * `ReceiptStepManager`), así que comparten la consulta: el paso 2 lee de ahí
 * los catálogos y, tras un 400 por renglón, rearma la orden elegida con lo que
 * ese término devuelve ahora. `keepPreviousData` conserva la lista pintada
 * mientras llega la búsqueda siguiente (`isPlaceholderData`).
 *
 * Un 4xx no se reintenta: es el rechazo de un usuario sin empresa
 * (`onboardingRejectionMessage`) y la segunda petición respondería lo mismo.
 */
export const useReceiptOnboardingData = (q = "") => {
  const { data, isLoading, isInitialError, error, isPlaceholderData } =
    useGuardedQuery<ReceiptOnboardingData>(
      {
        queryKey: receiptOnboardingQueryKey(q),
        queryFn: () => getReceiptOnboargingData(q),
        retry: retryUnlessClientError,
        placeholderData: keepPreviousData,
      },
      { toastId: "receipt-onboarding-refetch-error" },
    );

  return {
    onboardingData: data,
    isLoading,
    isInitialError,
    error,
    isPlaceholderData,
  };
};
