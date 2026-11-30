"use client";

import { createColumnHelper, type ColumnDef } from "@tanstack/react-table";
import { UserIcon, ViewIcon } from "@/src/components/Icons";
import { ActionMenu } from "@/src/components/ActionMenu";
import { FolioButton } from "@/src/components/FolioButton";
import { StatusBadge } from "@/src/components/StatusBadge";
import { PedidoFolioLink } from "@/src/features/orders/components/PedidoFolioLink";
import { formatExactQuantityValue } from "@/src/utils/formatCurrency";
import { formatShortDate } from "@/src/utils/formatDate";
import { PACKING_STATUS_CONFIG } from "../constants/packingStatus";
import type { PackingListItem } from "../interfaces/packing.interface";

const columnHelper = createColumnHelper<PackingListItem>();

/**
 * Columnas del listado de embarques en MODO SERVIDOR: `meta.serverSort` es el
 * campo de `ordering` (lista blanca en `packingsTable`). El detalle (un solo
 * diálogo, que se trae por id) vive en `PackingView`; el folio y "Ver Detalles"
 * llaman a `onViewDetail`.
 */
export const getPackingColumns = ({ onViewDetail }: { onViewDetail: (packingId: number) => void }) => [
  columnHelper.accessor("folio", {
    header: "Folio",
    meta: { serverSort: "folio" },
    cell: ({ row, getValue }) => (
      <FolioButton folio={getValue()} onClick={() => onViewDetail(row.original.id)} />
    ),
  }),
  columnHelper.accessor("picking_folio", {
    header: "Surtido",
    meta: { serverSort: "picking_folio" },
    cell: (info) => (
      <span className="font-mono text-sm text-slate-600 dark:text-slate-300">
        {info.getValue()}
      </span>
    ),
  }),
  columnHelper.accessor("pedido_folio", {
    header: "Pedido",
    meta: { serverSort: "pedido_folio" },
    cell: (info) => (
      <PedidoFolioLink
        pedidoId={info.row.original.pedido}
        folio={info.row.original.pedido_folio}
        from="packing"
      />
    ),
  }),
  columnHelper.accessor("estado", {
    header: "Estatus",
    meta: { serverSort: "estado" },
    cell: (info) => <StatusBadge status={info.getValue()} config={PACKING_STATUS_CONFIG} />,
  }),
  columnHelper.accessor("numero_cajas", {
    header: "Cajas",
    meta: { align: "right", serverSort: "numero_cajas" },
    cell: (info) => (
      <span className="text-sm tabular-nums text-slate-700 dark:text-slate-300">
        {info.getValue()}
      </span>
    ),
  }),
  // Sin orden: el backend no ordena por peso.
  columnHelper.display({
    id: "peso",
    header: "Peso",
    meta: { align: "right" },
    cell: ({ row }) => (
      <span className="text-sm tabular-nums text-slate-700 dark:text-slate-300">
        {formatExactQuantityValue(row.original.peso_total)} kg
      </span>
    ),
  }),
  columnHelper.accessor("operador_nombre", {
    header: "Operador",
    meta: { serverSort: "operador_nombre" },
    cell: (info) => (
      <div className="flex items-center gap-1.5">
        <UserIcon className="w-3 h-3 shrink-0 text-slate-400" />
        <span className="text-xs font-medium text-slate-600 dark:text-slate-300 truncate">
          {info.getValue()}
        </span>
      </div>
    ),
  }),
  columnHelper.accessor("created_at", {
    header: "Creado",
    meta: { serverSort: "created_at" },
    cell: (info) => (
      <span className="text-sm text-slate-700 dark:text-slate-200">
        {formatShortDate(info.getValue())}
      </span>
    ),
  }),
  columnHelper.display({
    id: "actions",
    header: "Acciones",
    meta: { align: "center" },
    cell: ({ row }) => (
      <div className="flex items-center justify-center">
        <ActionMenu
          items={[{ label: "Ver Detalles", icon: ViewIcon, onSelect: () => onViewDetail(row.original.id) }]}
          ariaLabel={`Acciones de ${row.original.folio}`}
        />
      </div>
    ),
  }),
] as ColumnDef<PackingListItem>[];
