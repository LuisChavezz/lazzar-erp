"use client";

import { createColumnHelper, type ColumnDef } from "@tanstack/react-table";
import { StatusBadge } from "@/src/components/StatusBadge";
import { textOrDash } from "@/src/components/DetailDialogPrimitives";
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
} from "@/src/features/work-order-avances/components/WorkOrderHeaderFilters";
import {
  COBERTURA_OPTIONS,
  OBSERVACIONES_OPTIONS,
} from "@/src/features/work-order-avances/constants/workOrderFilterOptions";
import { WORK_ORDER_MONTH_KEY } from "@/src/features/work-order-avances/constants/workOrderListTable";
import type { ColumnFilterOption } from "@/src/components/ColumnHeaderFilter";
import { EMBROIDERY_COVERAGE_CONFIG, embroideryStatusEntry } from "../constants/embroideryStatus";
import type { EmbroideryOrderListRow } from "../interfaces/embroidery.interface";

const columnHelper = createColumnHelper<EmbroideryOrderListRow>();

const FolioCell = ({
  order,
  onViewDetails,
}: {
  order: EmbroideryOrderListRow;
  onViewDetails: (id: number) => void;
}) => {
  // Acción única: abre la orden en su página completa
  // (`/manufacturing/embroidery/[id]`). Antes convivían dos entradas —el
  // diálogo sobre la tabla y la página— para la MISMA orden; se dejó solo la
  // página, que además de todo el detalle permite quedarse en ella, enlazarla y
  // navegar a su pedido y a sus órdenes hermanas.
  //
  // El diálogo (`EmbroideryOrderDetailDialog`) NO desaparece: sigue montado en
  // `EmbroideryView` para el 409 de duplicado del alta, que abre por id una
  // orden que puede no estar en la tabla.
  const menuItems: ActionMenuItem[] = [
    { label: "Ver Detalles", icon: ViewIcon, onSelect: () => onViewDetails(order.id) },
  ];
  return (
    <FolioActionMenu
      folio={order.folio_bordado}
      items={menuItems}
      status={
        <StatusBadge
          status={String(order.estatus_bordado)}
          config={{ [order.estatus_bordado]: embroideryStatusEntry(order.estatus_bordado, order.estatus_bordado_display) }}
        />
      }
    />
  );
};

/** Avance de bordado con la forma común (`cantidad_bordada_total` → realizada). */
const embroideryResumen = (row: EmbroideryOrderListRow) =>
  row.resumen_avance && {
    cantidad_programada: row.resumen_avance.cantidad_programada,
    cantidad_realizada_total: row.resumen_avance.cantidad_bordada_total,
    porcentaje_avance: row.resumen_avance.porcentaje_avance,
  };

/**
 * Columnas del listado de órdenes de bordado en MODO SERVIDOR
 * (`GET /produccion/orden-bordado/?ligero=true`, EC-1047). `meta.serverSort`
 * es el nombre de `ordering` del backend (lista blanca de EC-1063) y
 * `meta.serverFilter` la clave del filtro en la definición
 * (`workOrderListTables`). Una columna sin `serverSort` no ordena.
 *
 * Fábrica: el menú del folio necesita su callback (`onViewDetails`) desde la
 * vista, y el filtro de estatus las opciones de la pestaña vigente.
 *
 * La fila ligera no trae `detalles`: "Prendas" sale de `num_partidas` y de las
 * piezas programadas del avance.
 */
export const getEmbroideryOrderColumns = ({
  onViewDetails,
  statusOptions,
}: {
  onViewDetails: (id: number) => void;
  /** Estatus de la pestaña vigente, para el filtro del encabezado del folio. */
  statusOptions: ColumnFilterOption[];
}) => [
  // El folio es el menú de acciones de la fila (con ">") y lleva el estatus a
  // su lado: sin columnas aparte de "Estatus" ni "Acciones".
  columnHelper.accessor("folio_bordado", {
    size: 180,
    meta: { label: "Folio", serverSort: "folio_bordado", serverFilter: "estatus_bordado" },
    header: ({ column }) => (
      <FixedHeaderFilter column={column as never} title="Folio" label="estatus" options={statusOptions} />
    ),
    cell: ({ row }) => <FolioCell order={row.original} onViewDetails={onViewDetails} />,
  }),
  columnHelper.accessor((row) => row.pedido_folio ?? "", {
    id: "pedido_folio",
    header: "Pedido",
    meta: { serverSort: "pedido_folio" },
    // Folio del pedido clickeable al detalle 360° (`/orders/[id]`), con
    // `?from=embroidery` para que su "Volver" regrese a este listado. Sin folio
    // el guion también enlaza: el id existe siempre.
    cell: (info) => (
      <PedidoFolioLink
        pedidoId={info.row.original.pedido}
        folio={info.getValue()}
        from="embroidery"
        tone="accent"
        className={PEDIDO_LINK_VISIBLE_CLASS}
      />
    ),
  }),
  // Centro de confección: el maquilero (proveedor) o "Interno".
  columnHelper.accessor((row) => row.proveedor_nombre ?? "Interno", {
    id: "centro_confeccion",
    header: "Centro",
    meta: { serverSort: "proveedor_nombre" },
    cell: ({ row }) =>
      row.original.proveedor_nombre ? (
        <span className="text-sm text-slate-700 dark:text-slate-200 line-clamp-2">
          {row.original.proveedor_nombre}
        </span>
      ) : (
        <span className="inline-flex rounded-full bg-slate-100 dark:bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
          Interno
        </span>
      ),
  }),
  // Fecha pedido, Vence, Cantidad y Avance (ver `getWorkOrderProgressColumns`).
  ...getWorkOrderProgressColumns<EmbroideryOrderListRow>({
    fechaPedido: (row) => row.fecha_pedido,
    fechaVence: (row) => row.fecha_vence,
    // Bordado cuenta en `cantidad_bordada_total`.
    resumen: embroideryResumen,
    verbo: "bordadas",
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
  columnHelper.display({
    id: "detalles_resumen",
    header: "Prendas",
    cell: ({ row }) => (
      <WorkOrderPrendasCell
        partidas={row.original.num_partidas}
        piezas={embroideryResumen(row.original)?.cantidad_programada}
      />
    ),
  }),
  // Cobertura de la orden sobre su pedido: solo el badge. Se ordena y filtra
  // por `cobertura` (completa / parcial), el mismo valor que se pinta.
  columnHelper.accessor((row) => row.cobertura_completa, {
    id: "cobertura",
    meta: { label: "Cobertura", serverSort: "cobertura", serverFilter: "cobertura" },
    header: ({ column }) => (
      <FixedHeaderFilter column={column as never} title="Cobertura" label="cobertura" options={COBERTURA_OPTIONS} />
    ),
    cell: ({ row }) => (
      <StatusBadge
        status={String(row.original.cobertura_completa)}
        config={EMBROIDERY_COVERAGE_CONFIG}
      />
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
        // `||` y no `??`: el valor ausente llega como `""`.
        title={info.getValue() || undefined}
      >
        {textOrDash(info.getValue())}
      </span>
    ),
  }),
] as ColumnDef<EmbroideryOrderListRow>[];
