"use client";

import { DialogHeader } from "@/src/components/DialogHeader";
import { MainDialog } from "@/src/components/MainDialog";
import { useDialogSession } from "@/src/hooks/useDialogSession";
import { useMutationLock } from "@/src/hooks/useMutationLock";
import { updateRolePermissionsMutationKey } from "../hooks/useUpdateRolePermissions";
import { Role } from "../interfaces/role.interface";
import RolePermissions from "./RolePermissions";

interface RolePermissionsDialogProps {
  role: Role;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Diálogo "Permisos del rol". Mientras el guardado está en curso no se cierra
 * por ningún medio (mismo patrón que `PickingTransferDialog`): así no se pierde
 * la selección si el backend lo rechaza, ni ese guardado cierra una apertura
 * posterior. `key` monta contenido nuevo, con su propia lectura, en cada apertura.
 * El candado usa el rol de la apertura, como el formulario: `role` es el de la
 * fila y cambia si la lista se relee en otro orden.
 */
export function RolePermissionsDialog({ role, open, onOpenChange }: RolePermissionsDialogProps) {
  const session = useDialogSession(open, role);
  const saveLock = useMutationLock(updateRolePermissionsMutationKey(session.snapshot.id));

  return (
    <MainDialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !saveLock.isIdle()) return;
        onOpenChange(next);
      }}
      maxWidth="1000px"
      title={
        <DialogHeader
          title="Permisos del rol"
          subtitle={session.snapshot.nombre}
          statusColor="indigo"
        />
      }
    >
      <RolePermissions
        key={session.id}
        role={session.snapshot}
        onUpdated={() => onOpenChange(false)}
      />
    </MainDialog>
  );
}
