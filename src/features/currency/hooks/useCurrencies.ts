import { queryOptions } from "@tanstack/react-query";
import { LIST_QUERY_GC_TIME } from "@/src/constants/queryCache";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { getCurrencies } from "../services/actions";
import { Currency } from "../interfaces/currency.interface";

/** Catálogo de monedas; compartido con quien lo espera fuera de un componente (`ensureQueryData`). */
export const currenciesQueryOptions = () =>
  queryOptions<Currency[]>({
    queryKey: ["currencies"],
    queryFn: getCurrencies,
    gcTime: LIST_QUERY_GC_TIME,
  });

/**
 * Catálogo de monedas. No expone el `isError` crudo (ver `useGuardedQuery`):
 * un refetch fallido conserva lo cargado y avisa por toast. `data` sigue crudo
 * (`undefined` hasta la primera respuesta).
 */
export const useCurrencies = () => {
  const { data, hasLoaded, isLoading, isFetching, isInitialError, error, refetch } =
    useGuardedQuery(currenciesQueryOptions(), { toastId: "currencies-refetch-error" });

  return { data, hasLoaded, isLoading, isFetching, isInitialError, error, refetch };
};
