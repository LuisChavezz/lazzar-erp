"use client";

import type { Column, ColumnDef } from "@tanstack/react-table";
import { FilterHeader, type ColumnFilterOption } from "@/src/components/ColumnHeaderFilter";
import { FolioActionMenu } from "@/src/components/FolioActionMenu";
import { UserIcon, ViewIcon } from "@/src/components/Icons";
import { StatusBadge } from "@/src/components/StatusBadge";
import { textOrDash } from "@/src/components/DetailDialogPrimitives";
import { ALL_FILTER_OPTION } from "@/src/utils/columnFilterOptions";
import { formatShortDate, formatShortTime } from "@/src/utils/formatDate";
import { TRANSFER_STATUS_CONFIG } from "../constants/transferStatus";
import { useStockTransfersFiltros } from "../hooks/useStockTransfersTable";
import {
  TRANSFERENCIA_STATUSES,
  type TransferenciaListItem,
} from "../interfaces/stock-transfer.interface";

/**
 * Callbacks de la tabla. El detalle vive en `StockTransfersView`, nunca en la
 * celda (las celdas se desmontan al ordenar, paginar o filtrar; revertir una TR
 * agrega una fila arriba y puede mover la abierta a otra página, EC-945).
 */
interface StockTransfersColumnsCallbacks {
  onOpenDetail: (transferId: number) => void;
}

type TransferColumn = Column<TransferenciaListItem, unknown>;

/** Opciones FIJAS del estatus (el enum del backend), nunca de las filas: la tabla solo tiene una página. */
const STATUS_OPTIONS: ColumnFilterOption[] = [
  ALL_FILTER_OPTION,
  ...TRANSFERENCIA_STATUSES.map((status) => ({
    value: status,
    label: TRANSFER_STATUS_CONFIG[status].label ?? status,
    dotClassName: TRANSFER_STATUS_CONFIG[status].dot,
  })),
];

/** Usuarios con traspasos (`filtros/` sin filtros), con buscador. */
function UsuarioHeader({ column }: { column: TransferColumn }) {
  const { data, isLoading, isInitialError } = useStockTransfersFiltros();
  const options: ColumnFilterOption[] = [
    ALL_FILTER_OPTION,
    ...(data?.usuarios ?? []).map((u) => ({ value: String(u.id), label: u.nombre || `Usuario #${u.id}` })),
  ];
  return (
    <FilterHeader
      title="Usuario"
      column={column}
      options={options}
      label="usuario"
      searchable={{ placeholder: "Buscar usuario…" }}
      isLoading={isLoading}
      isError={isInitialError}
    />
  );
}

const almacenCell = (nombre: string) => (
  <span className="block truncate text-sm text-slate-700 dark:text-slate-200" title={nombre}>
    {nombre}
  </span>
);

/**
 * Columnas de Traspasos en MODO SERVIDOR: `meta.serverSort` es un campo de
 * `ordering` (lista blanca en `stockTransfersTable`) y `meta.serverFilter` un
 * filtro de la definición. Almacén y fechas van en la barra de arriba.
 *
 * La primera columna es el menú de la fila (`FolioActionMenu`): el folio con su
 * estatus debajo, como en Facturación; no hay columnas aparte "Estatus" ni
 * "Acciones".
 */
export const getStockTransfersColumns = ({
  onOpenDetail,
}: StockTransfersColumnsCallbacks): ColumnDef<TransferenciaListItem>[] => [
  {
    id: "status",
    accessorKey: "folio",
    size: 170,
    meta: { label: "Traspaso", serverSort: "folio", serverFilter: "status" },
    header: ({ column }) => (
      <FilterHeader title="Traspaso" column={column} options={STATUS_OPTIONS} label="estatus" />
    ),
    cell: ({ row }) => {
      const transfer = row.original;
      const folio = transfer.folio || `#${transfer.id}`;
      return (
        <FolioActionMenu
          folio={folio}
          menuLabel={`Traspaso ${folio}`}
          accent
          items={[{ label: "Ver detalle", icon: ViewIcon, onSelect: () => onOpenDetail(transfer.id) }]}
          status={<StatusBadge status={transfer.status} config={TRANSFER_STATUS_CONFIG} />}
        />
      );
    },
  },
  {
    id: "almacen_origen_nombre",
    accessorKey: "almacen_origen_nombre",
    header: "Origen",
    size: 200,
    meta: { label: "Origen", serverSort: "almacen_origen_nombre" },
    cell: ({ row }) => almacenCell(row.original.almacen_origen_nombre),
  },
  {
    id: "almacen_destino_nombre",
    accessorKey: "almacen_destino_nombre",
    header: "Destino",
    size: 200,
    meta: { label: "Destino", serverSort: "almacen_destino_nombre" },
    cell: ({ row }) => almacenCell(row.original.almacen_destino_nombre),
  },
  {
    id: "usuario",
    accessorKey: "usuario_nombre",
    size: 180,
    meta: { label: "Usuario", serverSort: "usuario_nombre", serverFilter: "usuario" },
    header: ({ column }) => <UsuarioHeader column={column} />,
    cell: ({ row }) => (
      <div className="flex min-w-0 items-center gap-1.5">
        <UserIcon className="w-3 h-3 shrink-0 text-slate-400" />
        <span className="text-xs font-medium text-slate-600 dark:text-slate-300 truncate">
          {row.original.usuario_nombre}
        </span>
      </div>
    ),
  },
  {
    id: "fecha_creacion",
    accessorKey: "fecha_creacion",
    header: "Fecha",
    size: 130,
    meta: { label: "Fecha", serverSort: "fecha_creacion" },
    cell: ({ row }) => {
      const raw = row.original.fecha_creacion;
      return (
        <div className="flex flex-col leading-tight">
          <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">{formatShortDate(raw)}</span>
          <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium">{formatShortTime(raw)}</span>
        </div>
      );
    },
  },
  {
    id: "observaciones",
    accessorKey: "observaciones",
    header: "Observaciones",
    meta: { label: "Observaciones", hideOnMobile: true },
    cell: ({ row }) => (
      <span className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-60 block">
        {textOrDash(row.original.observaciones)}
      </span>
    ),
  },
];
