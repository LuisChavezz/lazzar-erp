import { keepPreviousData } from "@tanstack/react-query";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import type { ReceiptOnboardingData } from "@/src/features/receipts/interfaces/receipt-onboarding.interface";
import { getRfidReconciliationOnboarding } from "../services/actions";
import { RFID_RECONCILIATION_ONBOARDING_KEY } from "../constants/rfidReconciliations";

/**
 * OC/OP sobre las que se puede levantar un encuadre y sus almacenes
 * (`GET .../onboarding/?vista=lista`, la misma forma que
 * `recepciones/onboarding/` pero sin el `detalle` de cada orden ni las SM,
 * EC-987). `q` (ya debounced) busca OC y OP en el servidor. Solo se consulta
 * con el alta abierta (`enabled`). Un 4xx no se reintenta.
 */
export const useRfidReconciliationOnboarding = (enabled: boolean, q = "") => {
  const { data, isLoading, isInitialError, error, isPlaceholderData } =
    useGuardedQuery<ReceiptOnboardingData>(
      {
        queryKey: [...RFID_RECONCILIATION_ONBOARDING_KEY, q],
        queryFn: () => getRfidReconciliationOnboarding(q),
        retry: retryUnlessClientError,
        enabled,
        placeholderData: enabled ? keepPreviousData : undefined,
      },
      { toastId: "rfid-reconciliation-onboarding-refetch-error" },
    );
  return { onboardingData: data, isLoading, isInitialError, error, isPlaceholderData };
};
