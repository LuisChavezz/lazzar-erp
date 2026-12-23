"use client";

import { ColumnDef } from "@tanstack/react-table";
import { Currency } from "../interfaces/currency.interface";
import { EditIcon, DeleteIcon } from "../../../components/Icons";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { useDeleteCurrency } from "../hooks/useDeleteCurrency";
import { useState } from "react";
import { ActionMenu, ActionMenuItem } from "@/src/components/ActionMenu";

const ActionsCell = ({
  currency,
  onEdit,
  canEdit,
  canDelete,
}: {
  currency: Currency;
  onEdit: (currency: Currency) => void;
  canEdit: boolean;
  canDelete: boolean;
}) => {
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const { mutate: deleteCurrency, isPending: isDeleting } = useDeleteCurrency();

  const menuItems: ActionMenuItem[] = [];
  if (canEdit) {
    menuItems.push({
      label: "Editar",
      icon: EditIcon,
      onSelect: () => onEdit(currency),
    });
  }
  if (canDelete) {
    menuItems.push({
      label: "Cancelar",
      icon: DeleteIcon,
      onSelect: () => setIsDeleteOpen(true),
      disabled: isDeleting,
    });
  }

  return (
    <div className="flex justify-center">
      <ActionMenu items={menuItems} />
      {canDelete && (
        <ConfirmDialog
          open={isDeleteOpen}
          onOpenChange={setIsDeleteOpen}
          title="Eliminar Moneda"
          description={`¿Estás seguro de que deseas eliminar la moneda "${currency.nombre}"? Esta acción no se puede deshacer.`}
          confirmText={isDeleting ? "Eliminando..." : "Eliminar"}
          confirmColor="red"
          onConfirm={() => {
            deleteCurrency(currency.codigo_iso);
            setIsDeleteOpen(false);
          }}
        />
      )}
    </div>
  );
};

export const getCurrencyColumns = ({
  onEdit,
  canEdit,
  canDelete,
}: {
  onEdit: (currency: Currency) => void;
  canEdit: boolean;
  canDelete: boolean;
}): ColumnDef<Currency>[] => {
  const columns: ColumnDef<Currency>[] = [
    {
      accessorKey: "codigo_iso",
      header: "Código ISO",
      cell: ({ row }) => (
        <span className="font-mono font-medium text-slate-700 dark:text-slate-300">
          {row.getValue("codigo_iso")}
        </span>
      ),
    },
    {
      accessorKey: "nombre",
      header: "Nombre",
      cell: ({ row }) => (
        <span className="font-medium text-slate-900 dark:text-white">
          {row.getValue("nombre")}
        </span>
      ),
    },
    {
      accessorKey: "simbolo",
      header: "Símbolo",
      cell: ({ row }) => (
        <span className="font-mono text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded text-sm">
          {row.getValue("simbolo")}
        </span>
      ),
    },
    {
      accessorKey: "activo",
      header: "Estatus",
      cell: ({ row }) => {
        const status = row.getValue("activo") as boolean;
        const styles = status
          ? "bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400"
          : "bg-slate-100 text-slate-600 dark:bg-slate-500/20 dark:text-slate-400";
        return (
          <span
            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${styles}`}
          >
            {status ? "Activo" : "Inactivo"}
          </span>
        );
      },
    },
  ];

  if (canEdit || canDelete) {
    columns.push({
      id: "actions",
      header: "Acciones",
      meta: { align: "center" },
      cell: ({ row }) => (
        <ActionsCell
          currency={row.original}
          onEdit={onEdit}
          canEdit={canEdit}
          canDelete={canDelete}
        />
      ),
    });
  }

  return columns;
};
