"use client";

import { ColumnDef } from "@tanstack/react-table";
import { User } from "../interfaces/user.interface";
import { ViewIcon, EditIcon, DeleteIcon } from "../../../components/Icons";
import { MainDialog } from "@/src/components/MainDialog";
import { ConfirmDialog } from "@/src/components/ConfirmDialog";
import { UserDetails } from "./UserDetails";
import { useState } from "react";
import UserForm from "./UserForm";
import { useDeleteUser } from "../hooks/useDeleteUser";
import { capitalize } from "@/src/utils/capitalize";
import { ActionMenu, ActionMenuItem } from "@/src/components/ActionMenu";

const ActionsCell = ({
  user,
  canView,
  canEdit,
  canDelete,
}: {
  user: User;
  canView: boolean;
  canEdit: boolean;
  canDelete: boolean;
}) => {
  const [isViewOpen, setIsViewOpen] = useState(false);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const { mutate: deleteUser } = useDeleteUser();

  const menuItems: ActionMenuItem[] = [];
  if (canView) {
    menuItems.push({
      label: "Ver Detalles",
      icon: ViewIcon,
      onSelect: () => setIsViewOpen(true),
    });
  }
  if (canEdit) {
    menuItems.push({
      label: "Editar",
      icon: EditIcon,
      onSelect: () => setIsEditOpen(true),
    });
  }
  if (canDelete) {
    menuItems.push({
      label: "Cancelar",
      icon: DeleteIcon,
      onSelect: () => setIsDeleteOpen(true),
    });
  }

  return (
    <div className="flex justify-center">
      <ActionMenu items={menuItems} />
      {canView && (
        <MainDialog
          open={isViewOpen}
          onOpenChange={setIsViewOpen}
          maxWidth="1000px"
          title={
            <div className="flex items-center gap-4 pb-4 border-b border-slate-200 dark:border-white/10 mb-4">
              <div>
                <h1 className="text-xl font-bold text-slate-900 dark:text-white font-display tracking-tight">
                  Detalles de Usuario
                </h1>
                <div className="flex items-center gap-2">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-sky-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-sky-500"></span>
                  </span>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Información Completa
                  </p>
                </div>
              </div>
            </div>
          }
        >
          <UserDetails user={user} />
        </MainDialog>
      )}

      {canEdit && (
        <MainDialog
          open={isEditOpen}
          onOpenChange={setIsEditOpen}
          maxWidth="1000px"
          title={
            <div className="flex items-center gap-4 pb-4 border-b border-slate-200 dark:border-white/10 mb-4">
              <div>
                <h1 className="text-xl font-bold text-slate-900 dark:text-white font-display tracking-tight">
                  Editar Usuario
                </h1>
                <div className="flex items-center gap-2">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                  </span>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Actualizar información
                  </p>
                </div>
              </div>
            </div>
          }
        >
          <UserForm onSuccess={() => setIsEditOpen(false)} defaultValues={user} />
        </MainDialog>
      )}

      {canDelete && (
        <ConfirmDialog
          open={isDeleteOpen}
          onOpenChange={setIsDeleteOpen}
          title="Eliminar Usuario"
          description={`¿Estás seguro de que deseas eliminar al usuario "${user.username}"? Esta acción no se puede deshacer.`}
          onConfirm={() => {
            deleteUser(user.id);
            setIsDeleteOpen(false);
          }}
          confirmText="Eliminar"
          confirmColor="red"
        />
      )}
    </div>
  );
};

export const getUserColumns = ({
  canRead,
  canEdit,
  canDelete,
}: {
  canRead: boolean;
  canEdit: boolean;
  canDelete: boolean;
}): ColumnDef<User>[] => {
  const columns: ColumnDef<User>[] = [
  {
    accessorKey: "username",
    header: "Usuario",
    cell: ({ row }) => (
      <div className="flex flex-col">
        <span className="font-medium text-slate-900 dark:text-white">
          {row.getValue("username")}
        </span>
        <span className="text-xs text-slate-500">
          {row.original.email}
        </span>
      </div>
    ),
  },
  {
    accessorKey: "first_name",
    header: "Nombre Completo",
    cell: ({ row }) => (
      <span className="text-sm text-slate-600 dark:text-slate-400">
        {row.original.first_name} {row.original.last_name}
      </span>
    ),
  },
  {
    accessorKey: "telefono",
    header: "Teléfono",
    cell: ({ row }) => (
      <span className="text-sm text-slate-600 dark:text-slate-400">
        {row.getValue("telefono") || "-"}
      </span>
    ),
  },
  {
    accessorKey: "is_admin_empresa",
    header: "Rol",
    cell: ({ row }) => {
      const isAdmin = row.original.is_admin_empresa;
      return (
        <span
          className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${
            isAdmin
              ? "bg-purple-100 text-purple-700 dark:bg-purple-500/10 dark:text-purple-400"
              : "bg-violet-100 text-violet-700 dark:bg-violet-500/10 dark:text-violet-400"
          }`}
        >
          {isAdmin ? "Admin Empresa" : "Usuario"}
        </span>
      );
    },
  },
  {
    accessorKey: "estatus",
    header: "Estatus",
    cell: ({ row }) => {
      const status = row.getValue("estatus") as string;
      const isActive = row.original.is_active;
      
      const styles =
        isActive && status === "activo"
          ? "bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400"
          : "bg-slate-100 text-slate-600 dark:bg-slate-500/20 dark:text-slate-400";
          
      return (
        <span
          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${styles}`}
        >
          {capitalize(status)}
        </span>
      );
    },
  },
  {
    accessorKey: "date_joined",
    header: "Fecha Registro",
    cell: ({ row }) => {
      const date = new Date(row.getValue("date_joined"));
      return (
        <span className="text-sm text-slate-600 dark:text-slate-400">
          {date.toLocaleDateString()}
        </span>
      );
    },
  },
  ];

  if (canRead || canEdit || canDelete) {
    columns.push({
      id: "actions",
      header: "Acciones",
      meta: { align: "center" },
      cell: ({ row }) => (
        <ActionsCell
          user={row.original}
          canView={canRead}
          canEdit={canEdit}
          canDelete={canDelete}
        />
      ),
    });
  }

  return columns;
};
