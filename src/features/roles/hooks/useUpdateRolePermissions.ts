import { useMutation, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { toastDrfError } from "@/src/utils/toastDrfError";
import { Role, RolePermissions } from "../interfaces/role.interface";
import { updateRolePermissions } from "../services/actions";
import { rolePermissionsQueryKey } from "./useRolePermissions";

/** Llave POR rol: candado del doble envío y del cierre del diálogo mientras guarda. */
export const updateRolePermissionsMutationKey = (roleId: Role["id"]) =>
  ["update-role-permissions", roleId] as const;

/**
 * `PUT /seguridad/roles/{id}/permisos/`: reemplaza la lista completa.
 *
 * La respuesta NO se escribe en la caché: devuelve los ids tal como se
 * enviaron, incluidos los que el backend descartó. Se invalida la lista de roles
 * (`exact`: su `permisos_count`). Los permisos del rol no se releen aquí, porque
 * cada apertura los lee; solo se cancela la lectura que siga en vuelo, que salió
 * antes de terminar el guardado y traería la lista anterior.
 *
 * `networkMode: "always"`: sin conexión falla de inmediato. En pausa, el
 * diálogo quedaría sin poder cerrarse hasta que volviera la red.
 */
export const useUpdateRolePermissions = (roleId: Role["id"]) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationKey: updateRolePermissionsMutationKey(roleId),
    networkMode: "always",
    mutationFn: (rolePermissions: RolePermissions) =>
      updateRolePermissions(roleId, rolePermissions),
    onSuccess: () => {
      void queryClient.cancelQueries({ queryKey: rolePermissionsQueryKey(roleId), exact: true });
      void queryClient.invalidateQueries({ queryKey: ["roles"], exact: true });
      toast.success("Permisos actualizados correctamente");
    },
    onError: (error) => toastDrfError(error, "No se pudieron actualizar los permisos"),
  });
};
