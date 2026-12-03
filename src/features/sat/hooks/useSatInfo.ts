import { LIST_QUERY_GC_TIME } from "@/src/constants/queryCache";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { getSatInfo } from "../services/actions";
import { SatCatalogsResponse } from "../interfaces/sat-info.interface";

interface UseSatInfoOptions {
  /**
   * `false` deja el observador montado sin pedir nada. Lo usa el detalle 360°
   * del pedido para pedir el catálogo desde el montaje de la página, en
   * paralelo con el pedido, solo en la hoja que lo pinta (EC-768).
   */
  enabled?: boolean;
}

/**
 * Catálogos del SAT. No expone el `isError` crudo (ver `useGuardedQuery`): un
 * refetch fallido conserva lo cargado y avisa por toast. `data` sigue crudo
 * (`undefined` hasta la primera respuesta).
 */
export const useSatInfo = ({ enabled = true }: UseSatInfoOptions = {}) => {
  const { data, hasLoaded, isLoading, isFetching, isInitialError, error, refetch } =
    useGuardedQuery<SatCatalogsResponse>(
      {
        queryKey: ["sat-info"],
        queryFn: getSatInfo,
        staleTime: 1000 * 60 * 60 * 24, // 24 hours
        gcTime: LIST_QUERY_GC_TIME,
        enabled,
      },
      { toastId: "sat-info-refetch-error" },
    );

  return { data, hasLoaded, isLoading, isFetching, isInitialError, error, refetch };
};
