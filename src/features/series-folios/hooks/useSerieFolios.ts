import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { getSerieFolios } from "../services/actions";
import { SerieFolio } from "../interfaces/serie-folio.interface";

/**
 * Catálogo de series y folios. No expone el `isError` crudo (ver
 * `useGuardedQuery`): un refetch fallido conserva lo cargado y avisa por toast.
 * `data` sigue crudo (`undefined` hasta la primera respuesta).
 */
export const useSerieFolios = () => {
  const { data, hasLoaded, isLoading, isFetching, isInitialError, error, refetch } =
    useGuardedQuery<SerieFolio[]>(
      { queryKey: ["series-folios"], queryFn: getSerieFolios },
      { toastId: "series-folios-refetch-error" },
    );

  return { data, hasLoaded, isLoading, isFetching, isInitialError, error, refetch };
};
