import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { firstDrfFieldMessage } from "@/src/utils/firstDrfFieldMessage";
import { createdOcFolio, createOcFromNeeds, getNeedGroups } from "../services/actions";
import { PRE_ORDERS_KEY } from "@/src/features/pre-orders/constants/preOrdersQueryKeys";

/**
 * Necesidades agrupadas por material. Llave `["purchase-needs", "grouped"]`.
 * Cambian desde otras sesiones (almacén confirma, se reciben OC), así que se
 * refrescan al montar y al enfocar.
 */
export const usePurchaseNeedGroups = () => {
  const { data, hasLoaded, isLoading, isFetching, isInitialError, refetch } = useGuardedQuery(
    {
      queryKey: ["purchase-needs", "grouped"],
      queryFn: getNeedGroups,
      staleTime: 0,
      refetchOnWindowFocus: true,
    },
    { toastId: "purchase-needs-refetch-error" },
  );
  return { groups: data ?? [], hasLoaded, isLoading, isFetching, isInitialError, refetch };
};

/**
 * Llave fija: un solo envío a la vez. La vista la consulta de forma síncrona
 * (`useMutationLock`) antes de llamar a `mutate` (EC-1087).
 */
export const CREATE_OC_FROM_NEEDS_MUTATION_KEY = ["create-oc-from-needs"] as const;

/** Crea UNA OC consolidada. */
export const useCreateOcFromNeeds = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationKey: CREATE_OC_FROM_NEEDS_MUTATION_KEY,
    mutationFn: createOcFromNeeds,
    onSuccess: (res) => {
      toast.success(
        createdOcFolio(res)
          ? `Orden de compra ${createdOcFolio(res)} creada en borrador.`
          : "Orden de compra creada en borrador.",
      );
      return Promise.all(
        [["purchase-needs"], ["purchase-orders"], PRE_ORDERS_KEY].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
    },
    onError: (error) =>
      toast.error(
        firstDrfFieldMessage(error) ??
          extractErrorMessage(error, "No se pudo crear la orden de compra."),
      ),
  });
};
