import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import { retryUnlessClientError } from "@/src/utils/retryUnlessClientError";
import { Role, RolePermissions } from "../interfaces/role.interface";
import { getRolePermissions } from "../services/actions";

/**
 * Permisos asignados a un rol (`GET /seguridad/roles/{id}/permisos/`).
 *
 * El guardado REEMPLAZA la lista entera, así que el formulario solo puede
 * partir de lo leído en ESTA apertura del diálogo: `refetchOnMount: "always"` +
 * `gcTime: 0`, y `useOpeningRead` con `dataUpdatedAt` e `isFetchedAfterMount`
 * (que también es `true` tras una lectura fallida, por eso no basta solo).
 * Mismo criterio que `usePedidoProgramarContexto`.
 *
 * El 404 (el rol ya no existe o es de otra empresa) es definitivo.
 */
export const useRolePermissions = (roleId: Role["id"]) => {
  const {
    data,
    dataUpdatedAt,
    isFetching,
    isFetchedAfterMount,
    isInitialError,
    isDefinitiveError,
    error,
    refetch,
  } = useGuardedQuery<RolePermissions>(
    {
      queryKey: ["roles", roleId, "permissions"],
      queryFn: () => getRolePermissions(roleId),
      retry: retryUnlessClientError,
      refetchOnMount: "always",
      gcTime: 0,
    },
    {
      toastId: "role-permissions-refetch-error",
      errorMessage: "No se pudieron actualizar los permisos del rol.",
      isDefinitiveError: isNotFoundError,
    },
  );

  return {
    data,
    dataUpdatedAt,
    isFetching,
    isFetchedAfterMount,
    isInitialError,
    isNotFound: isDefinitiveError,
    error,
    refetch,
  };
};
