import { ColumnDef, createColumnHelper, Row } from "@tanstack/react-table";
import { EditIcon, DeleteIcon } from "../../../components/Icons";
import { SerieFolio } from "../interfaces/serie-folio.interface";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { useDeleteSerieFolio } from "../hooks/useDeleteSerieFolio";
import { formatFolioRange } from "../utils/folioRange";
import { ActionMenu, ActionMenuItem } from "@/src/components/ActionMenu";
import { useState } from "react";

/**
 * Fila de la tabla: la serie tal como llega del backend más el nombre de su
 * sucursal ya resuelto. Es un modelo de vista, no un tipo del backend.
 *
 * El nombre viaja EN LA FILA y no se resuelve dentro del accessor con un `Map`
 * recibido por parámetro: TanStack guarda en caché el valor del accessor por
 * fila y solo lo recalcula cuando cambia `data`, no cuando cambian las
 * columnas. Si las series llegaban antes que el catálogo de sucursales, el
 * accessor se congelaba con `""` y la celda afirmaba "Sin sucursal" —falso: la
 * serie sí tiene— y la búsqueda no la encontraba. Al construir las filas en
 * `SerieFolioList` a partir de series + sucursales, la llegada del catálogo
 * produce un `data` nuevo y TanStack recalcula todo. Mismo arreglo que
 * `ContractRow` y `CalendarRow`.
 *
 * `null` = la sucursal no aparece en el catálogo (o todavía no llega).
 */
export type SerieFolioRow = SerieFolio & { sucursal_nombre: string | null };

const columnHelper = createColumnHelper<SerieFolioRow>();

const ActionsCell = ({
  row,
  onEdit,
  canEdit,
  canDelete,
}: {
  row: Row<SerieFolioRow>;
  onEdit: (serieFolio: SerieFolio) => void;
  canEdit: boolean;
  canDelete: boolean;
}) => {
  const { mutate: deleteSerieFolio, isPending } = useDeleteSerieFolio();
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);

  const menuItems: ActionMenuItem[] = [];
  if (canEdit) {
    menuItems.push({
      label: "Editar",
      icon: EditIcon,
      onSelect: () => onEdit(row.original),
    });
  }
  if (canDelete) {
    menuItems.push({
      label: "Cancelar",
      icon: DeleteIcon,
      onSelect: () => setIsDeleteOpen(true),
      disabled: isPending,
    });
  }

  return (
    <div className="flex justify-center">
      <ActionMenu items={menuItems} />
      {canDelete && (
        <ConfirmDialog
          open={isDeleteOpen}
          onOpenChange={setIsDeleteOpen}
          title="Eliminar Serie y Folio"
          description="¿Estás seguro de que deseas eliminar esta serie y folio? Esta acción no se puede deshacer."
          confirmText={isPending ? "Eliminando..." : "Eliminar"}
          onConfirm={() => {
            deleteSerieFolio(row.original);
            setIsDeleteOpen(false);
          }}
          confirmColor="red"
        />
      )}
    </div>
  );
};

const StatusBadge = ({ active }: { active: boolean }) => {
  const styles =
    active
      ? "bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400"
      : "bg-slate-100 text-slate-600 dark:bg-slate-500/20 dark:text-slate-400";
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${styles}`}>
      {active ? "Activo" : "Inactivo"}
    </span>
  );
};

export const getSerieFolioColumns = (
  onEdit: (serieFolio: SerieFolio) => void,
  permissions: { canEdit: boolean; canDelete: boolean }
) => {
  const columns = [
    columnHelper.accessor("tipo_documento", {
      header: "Tipo Documento",
      cell: (info) => (
        <span className="text-slate-700 dark:text-slate-200 font-medium">
          {info.getValue()}
        </span>
      ),
    }),
    columnHelper.accessor("serie", {
      header: "Serie",
      cell: (info) => (
        <span className="font-mono text-slate-600 dark:text-slate-300">
          {info.getValue()}
        </span>
      ),
    }),
    columnHelper.display({
      id: "rango",
      header: "Rango",
      cell: ({ row }) => (
        <span className="text-slate-600 dark:text-slate-300">
          {formatFolioRange(row.original)}
        </span>
      ),
    }),
    columnHelper.accessor("folio_actual", {
      header: "Folio Actual",
      cell: (info) => (
        <span className="text-slate-600 dark:text-slate-300">
          {info.getValue()}
        </span>
      ),
    }),
    // `accessor` (no `display`) con el nombre de sucursal YA resuelto en la
    // fila (ver `SerieFolioRow`), para que la columna participe en la búsqueda
    // global y en el orden. Un solo valor alimenta celda, búsqueda y orden.
    //
    // Mientras el nombre no se resuelve (catálogo cargando, caído, o sucursal
    // ajena a la empresa actual) se muestra el ID, NO "Sin sucursal": la serie
    // sí tiene sucursal y afirmar lo contrario confunde. "Sin sucursal" queda
    // solo para una serie que de verdad no la tenga. Siempre es string, así la
    // columna nunca queda fuera de la búsqueda (ver DataTable).
    columnHelper.accessor(
      (row) =>
        row.sucursal == null ? "Sin sucursal" : row.sucursal_nombre ?? String(row.sucursal),
      {
        id: "sucursal",
        header: "Sucursal",
        cell: (info) => (
          <span className="text-slate-500 dark:text-slate-400">{info.getValue()}</span>
        ),
      }
    ),
    columnHelper.accessor("activo", {
      header: "Estatus",
      cell: (info) => <StatusBadge active={info.getValue()} />,
    }),
  ] as ColumnDef<SerieFolioRow>[];

  if (permissions.canEdit || permissions.canDelete) {
    columns.push(
      columnHelper.display({
        id: "actions",
        header: "Acciones",
        meta: { align: "center" },
        cell: ({ row }) => (
          <ActionsCell
            row={row}
            onEdit={onEdit}
            canEdit={permissions.canEdit}
            canDelete={permissions.canDelete}
          />
        ),
      }) as ColumnDef<SerieFolioRow>
    );
  }

  return columns;
};
