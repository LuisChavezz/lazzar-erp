import { keepPreviousData } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import type { ReceiptOnboardingParams } from "@/src/features/receipts/interfaces/receipt-onboarding.interface";
import type { ReceiptOnboardingQueryData } from "@/src/features/receipts/hooks/useReceiptOnboardingData";
import { getRfidReconciliationOnboarding } from "../services/actions";
import { RFID_RECONCILIATION_ONBOARDING_KEY } from "../constants/rfidReconciliations";

/**
 * OC/OP sobre las que se puede levantar un encuadre y sus almacenes
 * (`GET .../onboarding/?vista=lista`, la misma forma que
 * `recepciones/onboarding/` pero sin el `detalle` de cada orden ni las SM,
 * EC-987). `q` (debounced) busca OC y OP en el servidor y `tipoCompra` acota
 * las OC. Solo se consulta con el alta abierta (`enabled`). Un 4xx no se
 * reintenta.
 */
export const useRfidReconciliationOnboarding = (enabled: boolean, params: ReceiptOnboardingParams) => {
  const { data, isLoading, isInitialError, error, isPlaceholderData, refetch } =
    useGuardedQuery<ReceiptOnboardingQueryData>(
      {
        queryKey: [...RFID_RECONCILIATION_ONBOARDING_KEY, params.q, params.tipoCompra ?? ""],
        queryFn: async () => ({
          ...(await getRfidReconciliationOnboarding(params)),
          requestParams: params,
        }),
        retry: retryUnlessClientError,
        enabled,
        placeholderData: enabled ? keepPreviousData : undefined,
      },
      { toastId: "rfid-reconciliation-onboarding-refetch-error" },
    );
  return {
    onboardingData: data,
    params,
    isLoading,
    isInitialError,
    error,
    isPlaceholderData,
    refetch,
  };
};
