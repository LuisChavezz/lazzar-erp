import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { getUsers } from "../services/actions";
import { User } from "../interfaces/user.interface";

/**
 * Catálogo de usuarios. No expone el `isError` crudo (ver `useGuardedQuery`):
 * un refetch fallido conserva lo cargado y avisa por toast. `data` sigue crudo
 * (`undefined` hasta la primera respuesta): distingue "aún no cargó" de
 * "cargó". RH ya no lo usa para pintar nombres: sus respuestas los traen
 * (EC-1036).
 */
export const useUsers = () => {
  const { data, hasLoaded, isLoading, isFetching, isInitialError, error, refetch } =
    useGuardedQuery<User[]>(
      { queryKey: ["users"], queryFn: getUsers },
      { toastId: "users-refetch-error" },
    );

  return { data, hasLoaded, isLoading, isFetching, isInitialError, error, refetch };
};
