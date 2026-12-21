import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { Permission } from "../interfaces/permission.interface";
import { getPermissions } from "../services/actions";

/**
 * Catálogo de permisos. Se relee en cada apertura del diálogo de permisos del
 * rol, sin caché que sobreviva al cierre: con uno viejo, un permiso ya asignado
 * podría no aparecer en pantalla. `dataUpdatedAt` e `isFetchedAfterMount` son
 * para `useOpeningRead`.
 */
export const usePermissions = () => {
  const { data, dataUpdatedAt, isFetching, isFetchedAfterMount, isInitialError, error, refetch } =
    useGuardedQuery<Permission[]>(
      {
        queryKey: ["permissions"],
        queryFn: getPermissions,
        retry: retryUnlessClientError,
        refetchOnMount: "always",
        gcTime: 0,
      },
      {
        toastId: "permissions-refetch-error",
        errorMessage: "No se pudo actualizar el catálogo de permisos.",
      },
    );

  return { data, dataUpdatedAt, isFetching, isFetchedAfterMount, isInitialError, error, refetch };
};
