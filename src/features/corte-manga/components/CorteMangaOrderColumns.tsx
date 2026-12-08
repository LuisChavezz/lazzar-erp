"use client";

import { type ColumnDef, createColumnHelper } from "@tanstack/react-table";
import { StatusBadge } from "@/src/components/StatusBadge";
import { type ActionMenuItem } from "@/src/components/ActionMenu";
import { FolioActionMenu } from "@/src/components/FolioActionMenu";
import { ViewIcon } from "@/src/components/Icons";
import { formatShortDate } from "@/src/utils/formatDate";
import { PEDIDO_LINK_VISIBLE_CLASS, PedidoFolioLink } from "@/src/features/orders/components/PedidoFolioLink";
import {
  getWorkOrderProgressColumns,
  WorkOrderPrendasCell,
} from "@/src/features/work-order-avances/components/workOrderListColumns";
import {
  FixedHeaderFilter,
  MonthHeaderFilter,
  OperatorHeaderFilter,
  BranchHeaderFilter,
} from "@/src/features/work-order-avances/components/WorkOrderHeaderFilters";
import {
  OBSERVACIONES_OPTIONS,
} from "@/src/features/work-order-avances/constants/workOrderFilterOptions";
import { WORK_ORDER_MONTH_KEY } from "@/src/features/work-order-avances/constants/workOrderListTable";
import type { ColumnFilterOption } from "@/src/components/ColumnHeaderFilter";
import { corteMangaStatusEntry } from "../constants/corteMangaOrderStatus";
import type { CorteMangaOrderListRow } from "../interfaces/corte-manga-order.interface";

const columnHelper = createColumnHelper<CorteMangaOrderListRow>();

const FolioCell = ({
  order,
  onViewDetails,
}: {
  order: CorteMangaOrderListRow;
  onViewDetails: (id: number) => void;
}) => {
  const menuItems: ActionMenuItem[] = [
    { label: "Ver Detalles", icon: ViewIcon, onSelect: () => onViewDetails(order.id) },
  ];
  return (
    <FolioActionMenu
      folio={order.folio_ocm}
      items={menuItems}
      status={
        <StatusBadge
          status={String(order.estatus_corte)}
          config={{ [order.estatus_corte]: corteMangaStatusEntry(order.estatus_corte, order.estatus_corte_display) }}
        />
      }
    />
  );
};

/**
 * Columnas del listado en MODO SERVIDOR (`?ligero=true`, EC-1047).
 * `meta.serverSort` es el nombre de `ordering` del backend (lista blanca de
 * EC-1063) y `meta.serverFilter` la clave del filtro en la definición
 * (`workOrderListTables`). Una columna sin `serverSort` no ordena. La fila
 * ligera no trae `detalles`: "Prendas" sale de `num_partidas` y de las piezas
 * programadas del avance.
 */
export const getCorteMangaOrderColumns = ({
  onViewDetails,
  statusOptions,
}: {
  onViewDetails: (id: number) => void;
  /** Estatus de la pestaña vigente, para el filtro del encabezado del folio. */
  statusOptions: ColumnFilterOption[];
}) => [
  // El folio es el menú de acciones de la fila y lleva el estatus a su lado.
  columnHelper.accessor("folio_ocm", {
    size: 180,
    meta: { label: "Folio", serverSort: "folio_ocm", serverFilter: "estatus_corte" },
    header: ({ column }) => (
      <FixedHeaderFilter column={column as never} title="Folio" label="estatus" options={statusOptions} />
    ),
    cell: ({ row }) => <FolioCell order={row.original} onViewDetails={onViewDetails} />,
  }),
  columnHelper.accessor((row) => row.pedido_folio ?? "", {
    id: "pedido_folio",
    header: "Pedido",
    meta: { serverSort: "pedido_folio" },
    // Folio del pedido clickeable al detalle 360° (`/orders/[id]`); sin folio
    // el guion también enlaza: el id existe siempre.
    cell: (info) => (
      <PedidoFolioLink
        pedidoId={info.row.original.pedido}
        folio={info.getValue()}
        from="corte-manga"
        tone="accent"
        className={PEDIDO_LINK_VISIBLE_CLASS}
      />
    ),
  }),
  ...getWorkOrderProgressColumns<CorteMangaOrderListRow>({
    fechaPedido: (row) => row.fecha_pedido,
    fechaVence: (row) => row.fecha_vence,
    resumen: (row) => row.resumen_avance,
    verbo: "cortadas",
  }),
  columnHelper.display({
    id: "detalles_resumen",
    header: "Prendas",
    cell: ({ row }) => (
      <WorkOrderPrendasCell
        partidas={row.original.num_partidas}
        piezas={row.original.resumen_avance?.cantidad_programada}
      />
    ),
  }),
  columnHelper.accessor("sucursal_nombre", {
    meta: { label: "Sucursal", serverSort: "sucursal_nombre", serverFilter: "sucursal" },
    header: ({ column }) => <BranchHeaderFilter column={column as never} title="Sucursal" />,
    cell: (info) => (
      <span className="text-sm text-slate-600 dark:text-slate-300">
        {info.getValue() || "—"}
      </span>
    ),
  }),
  columnHelper.accessor((row) => row.usuario_nombre ?? "", {
    id: "usuario_nombre",
    meta: { label: "Operador", serverSort: "usuario_nombre", serverFilter: "usuario_asignado" },
    header: ({ column }) => <OperatorHeaderFilter column={column as never} title="Operador" />,
    cell: (info) => (
      <span className="text-sm text-slate-600 dark:text-slate-300">
        {info.getValue() || "—"}
      </span>
    ),
  }),
  columnHelper.accessor("fecha_inicio", {
    meta: { label: "Alta", serverSort: "fecha_inicio", serverFilter: WORK_ORDER_MONTH_KEY },
    header: ({ column }) => <MonthHeaderFilter column={column as never} title="Alta" />,
    cell: (info) => (
      <span className="text-sm text-slate-700 dark:text-slate-200">
        {formatShortDate(info.getValue())}
      </span>
    ),
  }),
  columnHelper.accessor((row) => row.observaciones ?? "", {
    id: "observaciones",
    meta: { label: "Observaciones", serverSort: "observaciones", serverFilter: "con_observaciones" },
    header: ({ column }) => (
      <FixedHeaderFilter
        column={column as never}
        title="Observaciones"
        label="observaciones"
        options={OBSERVACIONES_OPTIONS}
        menuAlign="end"
      />
    ),
    cell: (info) => (
      <span
        className="block max-w-64 truncate text-sm text-slate-600 dark:text-slate-300"
        title={info.getValue() || undefined}
      >
        {info.getValue() || "—"}
      </span>
    ),
  }),
] as ColumnDef<CorteMangaOrderListRow>[];
