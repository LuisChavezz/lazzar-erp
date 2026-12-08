"use client";

import { createColumnHelper, type ColumnDef } from "@tanstack/react-table";
import { createContext, useContext } from "react";
import {
  MonthHeaderFilter,
  StatusHeaderFilter,
  useWorkOrderListContext,
} from "@/src/features/work-order-avances/components/WorkOrderHeaderFilters";
import type { ProductionOrderListItem } from "../interfaces/production-order.interface";
import { FolioActionMenu } from "@/src/components/FolioActionMenu";
import type { ActionMenuItem } from "@/src/components/ActionMenu";
import { RouteIcon, ViewIcon } from "@/src/components/Icons";
import { StatusBadge } from "@/src/components/StatusBadge";
import { PEDIDO_LINK_VISIBLE_CLASS, PedidoFolioLink } from "@/src/features/orders/components/PedidoFolioLink";
import {
  CantidadCell,
  CentroConfeccionCell,
  FechaCell,
  RUTA_CRITICA_ETAPAS,
  RutaCriticaTracker,
  VenceCell,
} from "./ProductionOrderListCells";
import { productionOrderStatusEntry } from "../constants/productionOrderStatus";
import { opListPedidoRefs, pedidoRefLabel } from "../utils/opPedidos";
import { PreOrdenLink } from "./PreOrdenLink";
import { formatShortDate } from "@/src/utils/formatDate";

const columnHelper = createColumnHelper<ProductionOrderListItem>();

/**
 * Lo que el folio necesita de la lista: abrir la ruta crítica (el diálogo vive
 * en `ProductionOrderList`). "Ver detalle" y las opciones de estatus llegan por
 * `WorkOrderListContext`, como en OB/OR/OCM.
 */
export const ProductionOrderListContext = createContext<{
  onOpenCriticalPath: (row: ProductionOrderListItem) => void;
}>({ onOpenCriticalPath: () => {} });

const FolioCell = ({ row }: { row: ProductionOrderListItem }) => {
  const { onViewDetails } = useWorkOrderListContext();
  const { onOpenCriticalPath } = useContext(ProductionOrderListContext);
  const menuItems: ActionMenuItem[] = [
    {
      label: 'Ver detalle',
      icon: ViewIcon,
      onSelect: () => onViewDetails(row.op_id),
    },
    {
      label: 'Ruta crítica',
      icon: RouteIcon,
      onSelect: () => onOpenCriticalPath(row),
    },
  ];

  return (
    <FolioActionMenu
      folio={row.folio_op}
      items={menuItems}
      status={
        <StatusBadge
          status={String(row.estatus_op)}
          config={{ [row.estatus_op]: productionOrderStatusEntry(row.estatus_op, row.estatus_op_display) }}
        />
      }
    />
  );
};

// Una OP puede cubrir varios pedidos (`pedidos`, principal primero); sin ese
// campo queda el pedido único de siempre (`pedido_folio` o `Pedido #id`).
const pedidoFolioOf = (row: ProductionOrderListItem) =>
  opListPedidoRefs(row).map(pedidoRefLabel).join(', ');

/**
 * Columnas del listado de órdenes de producción en MODO SERVIDOR (EC-1047):
 * una constante de MÓDULO, con encabezados de módulo, para que un menú de
 * filtro abierto no se remonte con cada render. "Ver detalle" (que NAVEGA a
 * `/manufacturing/production-orders/[id]` con `op_id`), la ruta crítica y las
 * opciones de estatus de la pestaña llegan por contexto
 * (`WorkOrderListContext`, `ProductionOrderListContext`).
 */
export const PRODUCTION_ORDER_COLUMNS: ColumnDef<ProductionOrderListItem, unknown>[] = [
    // Folio OP: es el menú de acciones de la fila (con ">") y lleva el estatus
    // a su lado; sin columnas aparte de "Estatus" ni "Acciones".
    columnHelper.accessor('folio_op', {
      header: StatusHeaderFilter,
      meta: { label: 'Folio OP', serverSort: 'folio_op', serverFilter: 'estatus_op' },
      size: 180,
      cell: ({ row }) => <FolioCell row={row.original} />,
    }),

    // Pedidos ligados: enlace al detalle 360° de cada uno sin abrir la OP. El
    // valor de la columna (búsqueda y orden) es la lista de folios.
    columnHelper.accessor((row) => pedidoFolioOf(row), {
      id: 'pedido',
      header: 'Pedido',
      // El backend ordena por el folio del pedido principal (o `Pedido #id`).
      meta: { serverSort: 'pedido' },
      size: 160,
      cell: ({ row }) => {
        const refs = opListPedidoRefs(row.original);
        const preOrden = row.original.pre_orden;
        if (refs.length === 0) {
          return preOrden ? (
            <PreOrdenLink preOrden={preOrden} />
          ) : (
            <span className="text-xs text-slate-400 dark:text-slate-500">Sin pedido</span>
          );
        }
        // En azul y subrayado punteado desde el inicio: se nota que lleva al pedido.
        return (
          <span className="flex flex-wrap gap-x-2 gap-y-0.5">
            {refs.map((ref) => (
              <PedidoFolioLink
                key={ref.id}
                pedidoId={ref.id}
                folio={pedidoRefLabel(ref)}
                from="production-orders"
                tone="accent"
                className={PEDIDO_LINK_VISIBLE_CLASS}
              />
            ))}
            {preOrden && <PreOrdenLink preOrden={preOrden} />}
          </span>
        );
      },
    }),

    // Centro de confección (maquilero o interno).
    columnHelper.accessor((row) => (row.centro_confeccion === null ? 'Interno' : row.centro_confeccion?.nombre ?? ''), {
      id: 'centro_confeccion',
      header: 'Centro de confección',
      meta: { serverSort: 'centro_confeccion' },
      size: 170,
      cell: ({ row }) => <CentroConfeccionCell order={row.original} />,
    }),

    columnHelper.accessor((row) => row.fecha_pedido ?? undefined, {
      id: 'fecha_pedido',
      header: 'Fecha pedido',
      meta: { serverSort: 'fecha_pedido' },
      size: 115,
      cell: ({ row }) => <FechaCell value={row.original.fecha_pedido} />,
    }),

    columnHelper.accessor((row) => row.fecha_vence ?? undefined, {
      id: 'fecha_vence',
      header: 'Vence',
      meta: { serverSort: 'fecha_vence' },
      size: 110,
      cell: ({ row }) => <VenceCell value={row.original.fecha_vence} />,
    }),

    columnHelper.accessor((row) => row.cantidad_total, {
      id: 'cantidad_total',
      header: 'Cantidad',
      size: 100,
      meta: { align: 'right', serverSort: 'cantidad_total' },
      cell: ({ row }) => <CantidadCell value={row.original.cantidad_total} />,
    }),

    // Ruta crítica: avance por etapa, ordena por etapas completas.
    columnHelper.accessor(
      (row) =>
        row.ruta_critica
          ? RUTA_CRITICA_ETAPAS.filter(({ key }) => row.ruta_critica?.[key] === 'completo').length
          : undefined,
      {
        id: 'ruta_critica',
        header: 'Ruta crítica',
        // Etapas completas (0 a 5), las mismas que pinta el tracker.
        meta: { serverSort: 'ruta_critica' },
        size: 150,
        cell: ({ row }) => <RutaCriticaTracker order={row.original} />,
      },
    ),

    // Fecha inicio
    columnHelper.accessor('fecha_inicio', {
      // Mes de inicio (`?mes_inicio=`, enviado como `fecha_inicio_desde/hasta`).
      header: MonthHeaderFilter,
      meta: { label: 'Fecha inicio', serverSort: 'fecha_inicio', serverFilter: 'mes_inicio' },
      size: 130,
      cell: ({ getValue }) => {
        // Día de México, el mismo que el detalle de la OP (`formatShortDate`).
        return (
          <span className="text-xs tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
            {formatShortDate(getValue())}
          </span>
        );
      },
    }),

    // Fecha fin
    //
    // `accessorFn` que colapsa `null` a `''` — mismo bug de
    // `getColumnCanGlobalFilter`/`flatRows[0]` que ya documenta
    // `CorteMangaOrderColumns.tsx`. `id` explícito conserva la
    // visibilidad/orden de columna que guarda `DataTable`; `fecha_fin` es
    // nula en toda orden aún no terminada.
    columnHelper.accessor((row) => row.fecha_fin ?? '', {
      id: 'fecha_fin',
      // Mes de fin (`?mes_fin=`, enviado como `fecha_fin_desde/hasta`); el
      // backend deja fuera las OP sin fecha fin. Sin opción "Sin fecha fin".
      header: MonthHeaderFilter,
      meta: { label: 'Fecha fin', serverSort: 'fecha_fin', serverFilter: 'mes_fin' },
      size: 130,
      cell: ({ getValue }) => {
        const val = getValue();
        if (!val) {
          return <span className="text-xs text-slate-400 dark:text-slate-600 italic">—</span>;
        }
        const fecha = new Date(val);
        const hoy   = new Date();
        const vencida = fecha < hoy;
        return (
          <span
            className={`text-xs tabular-nums whitespace-nowrap ${
              vencida
                ? 'text-red-600 dark:text-red-400 font-medium'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {formatShortDate(val)}
          </span>
        );
      },
    }),

] as ColumnDef<ProductionOrderListItem, unknown>[];
