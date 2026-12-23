import { useMemo } from "react";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { getCustomerAddresses } from "../services/actions";
import { CustomerAddress } from "../interfaces/customer-address.interface";

interface UseCustomerAddressesOptions {
  customerId: number;
  enabled?: boolean;
  /**
   * Relee al montar aunque la caché siga vigente, sin toast si falla: el diálogo
   * de direcciones pinta su propio aviso (EC-1168). La lectura se cancela al
   * desmontar; si no, una apertura posterior se uniría a la petición vieja en
   * vez de lanzar la suya. Sin la opción, el hook se comporta como siempre.
   */
  rereadOnMount?: boolean;
}

interface UseCustomerAddressesResult {
  addresses: CustomerAddress[];
  isLoading: boolean;
  /** Solo si NUNCA cargó: un refetch fallido conserva las direcciones y avisa por toast. */
  isInitialError: boolean;
  /** Lo que `useOpeningRead` necesita para saber si ya se leyó en esta apertura. */
  data: CustomerAddress[] | undefined;
  dataUpdatedAt: number;
  isFetching: boolean;
  isFetchedAfterMount: boolean;
  refetch: () => Promise<unknown>;
}

/**
 * Direcciones de envío de UN cliente, filtradas por el backend (`?cliente=`)
 * en vez de bajar las de toda la empresa y filtrarlas aquí (EC-768).
 *
 * Solo se consulta con un pk entero positivo: el backend responde 400 a un
 * `?cliente=` que no es entero, así que un `0`/`NaN` nunca sale a la red,
 * aunque quien llama pase `enabled: true`.
 */
export const useCustomerAddresses = ({
  customerId,
  enabled = true,
  rereadOnMount = false,
}: UseCustomerAddressesOptions): UseCustomerAddressesResult => {
  const hasValidCustomerId = Number.isInteger(customerId) && customerId > 0;
  const {
    data,
    dataUpdatedAt,
    isLoading,
    isFetching,
    isFetchedAfterMount,
    isInitialError,
    refetch,
  } = useGuardedQuery(
    {
      queryKey: ["customer-addresses", customerId],
      // Arrow a propósito: con la función pelada React Query le inyectaría su
      // `QueryFunctionContext` como `clienteId`.
      queryFn: (context) =>
        // Leer `signal` es lo que hace que TanStack cancele al desmontar.
        getCustomerAddresses(customerId, rereadOnMount ? context.signal : undefined),
      enabled: enabled && hasValidCustomerId,
      ...(rereadOnMount ? { refetchOnMount: "always" as const } : {}),
    },
    { toastId: "customer-addresses-refetch-error", silent: rereadOnMount },
  );

  const addresses = useMemo(() => data ?? [], [data]);

  return {
    addresses,
    data,
    dataUpdatedAt,
    isLoading,
    isFetching,
    isFetchedAfterMount,
    isInitialError,
    refetch,
  };
};
