import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { getRoles } from "../services/actions";
import { Role } from "../interfaces/role.interface";

/**
 * Catálogo de roles. No expone el `isError` crudo (ver `useGuardedQuery`): un
 * refetch fallido conserva lo cargado y avisa por toast. `data` sigue crudo
 * (`undefined` hasta la primera respuesta).
 */
export const useRoles = () => {
  const { data, hasLoaded, isLoading, isFetching, isInitialError, error, refetch } =
    useGuardedQuery<Role[]>(
      { queryKey: ["roles"], queryFn: getRoles },
      { toastId: "roles-refetch-error" },
    );

  return { data, hasLoaded, isLoading, isFetching, isInitialError, error, refetch };
};
