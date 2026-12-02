import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { getCompanyBranches } from "../services/actions";

/**
 * No expone el `isError` crudo: `isInitialError` solo es `true` si la consulta
 * de ESTA empresa nunca cargó; un refetch fallido con datos en caché conserva
 * lo cargado y avisa por toast (`useGuardedQuery`). `error` sigue la misma
 * regla. Mismo contrato que `useProductCategories`.
 */
export const useCompanyBranches = (companyId: number | null | undefined) => {
  const { data, hasLoaded, isLoading, isInitialError, error, refetch } = useGuardedQuery(
    {
      queryKey: ["branches", companyId],
      queryFn: () => getCompanyBranches(companyId!),
      enabled: !!companyId,
    },
    { toastId: "branches-refetch-error" },
  );

  const branches = data ?? [];

  return {
    branches,
    /** `true` solo con una respuesta real de esta empresa (no `[]` por defecto). */
    hasLoaded,
    isLoading,
    isInitialError,
    error,
    /** Para el "Reintentar" de una carga inicial fallida. */
    refetch,
  };
};
