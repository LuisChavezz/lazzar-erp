"use client";

import { useState } from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { FolioLink } from "@/src/components/FolioLink";
import { ACTIONABLE_TEXT_CLASS } from "@/src/components/folioStyles";
import { productionOrderDetailPath } from "@/src/constants/workOrderRoutes";
import { useSession } from "next-auth/react";
import { Button } from "@/src/components/Button";
import { hasProductionPermission } from "@/src/utils/productionPermissions";
import { CreateResurtidoDialog } from "./CreateResurtidoDialog";
import { PedidoVinculadoFolio } from "@/src/features/orders/components/PedidoVinculadoFolio";
import { preOrderReference, isResurtido } from "../utils/preOrderOrigin";
import { createColumnHelper, type ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/src/components/DataTable";
import { ListTabs } from "@/src/components/ListTabs";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { useListExport } from "@/src/hooks/useListExport";
import { useUrlListTab } from "@/src/hooks/useUrlListTab";
import { exportDate } from "@/src/utils/listExport";
import { textOrDash } from "@/src/components/DetailDialogPrimitives";
import { formatQuantityValue } from "@/src/utils/formatCurrency";
import { formatShortCalendarDate } from "@/src/utils/formatDate";
import { usePreOrdersTable } from "../hooks/usePreOrders";
import { usePreOrderStatusSummary } from "../hooks/usePreOrderStatusSummary";
import { SemaforoBadge } from "./PreOrderTracking";
import { isClosedPreOrderStatus } from "../constants/preOrderStatus";
import {
  PRE_ORDER_CLOSED_STATUSES,
  PRE_ORDER_DEFAULT_TAB,
  PRE_ORDER_OPEN_STATUSES,
  PRE_ORDER_TABS,
  preOrderResumenParams,
  type PreOrderTab,
} from "../constants/preOrdersTable";
import { PRE_ORDERS_KEY } from "../constants/preOrdersQueryKeys";
import { PreOrderTrackerMini } from "./PreOrderTracker";
import type { PreOrderListItem } from "../interfaces/pre-order.interface";
import { linkedPedidoClientes } from "../utils/pedidosOmitidos";


const LINK_TYPOGRAPHY = "font-mono text-sm font-semibold";

const columnHelper = createColumnHelper<PreOrderListItem>();

const columns = [
  columnHelper.accessor((row) => preOrderReference(row), {
    id: "referencia",
    header: "Origen",
    size: 150,
    meta: { serverSort: "referencia" },
    cell: ({ row }) => (
      <div className="flex flex-col items-start gap-1 min-w-0">
        <Link href={`/manufacturing/pre-orders/${row.original.id}`} className={`${LINK_TYPOGRAPHY} truncate max-w-full ${ACTIONABLE_TEXT_CLASS}`} title="Ver pre-orden">
          {preOrderReference(row.original)}
        </Link>
        {isResurtido(row.original) && (
          <span className="rounded-full bg-violet-50 dark:bg-violet-500/10 px-2 py-0.5 text-[10px] font-semibold text-violet-700 dark:text-violet-400">
            Resurtido
          </span>
        )}
        {(row.original.pedidos_vinculados?.length ?? 0) > 0 && (
          <span className="flex flex-wrap gap-x-2 text-[11px]" title="Pedidos ligados">
            {row.original.pedidos_vinculados!.slice(0, 2).map((p) => (
              <span key={p.id} className="font-mono text-[11px]"><PedidoVinculadoFolio pedidoVinculado={{ id: p.id, folio: p.folio || `#${p.id}` }} pedidoFolio={p.folio} from="pre-orders" /></span>
            ))}
            {row.original.pedidos_vinculados!.length > 2 && (
              <span className="text-slate-400">+{row.original.pedidos_vinculados!.length - 2}</span>
            )}
          </span>
        )}
      </div>
    ),
  }),
  columnHelper.accessor((row) => row.cliente_nombre ?? "", {
    id: "cliente_nombre",
    header: "Cliente",
    size: 170,
    meta: { serverSort: "cliente_nombre" },
    cell: ({ row }) => (
      <span className="text-sm text-slate-700 dark:text-slate-200 line-clamp-2">
        {row.original.cliente_nombre
          ? row.original.cliente_nombre
          : (row.original.pedidos_vinculados?.length ?? 0) > 0
            ? linkedPedidoClientes(row.original).join(", ") || "—"
            : isResurtido(row.original)
              ? "Stock interno"
              : textOrDash(row.original.cliente_nombre)}
      </span>
    ),
  }),
  columnHelper.accessor("estatus_display", {
    header: "Seguimiento",
    size: 190,
    meta: { serverSort: "estatus_display" },
    cell: ({ row }) => (
      <div className="flex flex-col items-start gap-1">
        <PreOrderTrackerMini estatus={row.original.estatus} late={row.original.semaforo === "rojo"} />
        {row.original.regreso && row.original.estatus === "faltan_materiales" && (
          <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400" title={row.original.regreso.motivo}>
            Regresó: otra OP usó el material
          </span>
        )}
      </div>
    ),
  }),
  // El backend ordena rojo → amarillo → verde (lo urgente primero).
  columnHelper.accessor((row) => row.semaforo, {
    id: "semaforo",
    header: "Material",
    size: 110,
    meta: { serverSort: "semaforo" },
    cell: ({ row }) =>
      isClosedPreOrderStatus(row.original.estatus) ? (
        <span className="text-xs text-slate-400 dark:text-slate-500">—</span>
      ) : (
        <SemaforoBadge semaforo={row.original.semaforo} compact />
      ),
  }),
  columnHelper.accessor((row) => row.fecha_compromiso ?? undefined, {
    id: "fecha_compromiso",
    header: "Compromiso",
    size: 110,
    meta: { serverSort: "fecha_compromiso" },
    cell: ({ row }) => (
      <span className="tabular-nums text-sm text-slate-700 dark:text-slate-200">
        {formatShortCalendarDate(row.original.fecha_compromiso)}
      </span>
    ),
  }),
  columnHelper.accessor((row) => row.fecha_estimada_material ?? undefined, {
    id: "fecha_estimada_material",
    header: "Llega material",
    size: 110,
    meta: { serverSort: "fecha_estimada_material" },
    cell: ({ row }) => (
      <span className="tabular-nums text-sm text-slate-700 dark:text-slate-200">
        {row.original.fecha_estimada_material
          ? formatShortCalendarDate(row.original.fecha_estimada_material)
          : "—"}
      </span>
    ),
  }),
  columnHelper.accessor((row) => row.materiales_faltantes, {
    id: "materiales_faltantes",
    header: "Faltan",
    size: 70,
    meta: { align: "right", serverSort: "materiales_faltantes" },
    cell: ({ row }) => {
      const n = row.original.materiales_faltantes;
      if (n === undefined) return <span className="text-xs text-slate-400">—</span>;
      return (
        <span className={`tabular-nums text-sm font-semibold ${n > 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"}`}>
          {n}
        </span>
      );
    },
  }),
  columnHelper.accessor((row) => row.dias_en_estatus, {
    id: "dias_en_estatus",
    header: "Días aquí",
    size: 80,
    meta: { align: "right", serverSort: "dias_en_estatus" },
    cell: ({ row }) => (
      <span className="tabular-nums text-sm text-slate-600 dark:text-slate-300">
        {row.original.dias_en_estatus ?? "—"}
      </span>
    ),
  }),
  columnHelper.accessor("piezas_total", {
    header: "Piezas",
    size: 75,
    meta: { align: "right", serverSort: "piezas_total" },
    cell: (info) => <span className="tabular-nums text-sm">{formatQuantityValue(info.getValue())}</span>,
  }),
  columnHelper.accessor((row) => row.op_folio ?? "", {
    id: "op_folio",
    header: "OP",
    size: 110,
    meta: { serverSort: "op_folio" },
    cell: ({ row }) =>
      row.original.op ? (
        // Sin `R-PRODUCCION-OP` (la regla de la ruta), folio sin enlace (EC-895).
        <FolioLink
          href={productionOrderDetailPath(row.original.op)}
          className={LINK_TYPOGRAPHY}
          plainTypography="font-mono text-xs"
          plainClassName="text-slate-600 dark:text-slate-300"
        >
          {row.original.op_folio || `#${row.original.op}`}
        </FolioLink>
      ) : (
        <span className="text-xs text-slate-400 dark:text-slate-500">Sin OP</span>
      ),
  }),
] as ColumnDef<PreOrderListItem>[];

/** Cliente visible de la fila, el mismo que pinta la columna. */
const clienteText = (row: PreOrderListItem) =>
  row.cliente_nombre ||
  ((row.pedidos_vinculados?.length ?? 0) > 0
    ? linkedPedidoClientes(row).join(", ")
    : isResurtido(row)
      ? "Stock interno"
      : "");

const EXPORT_COLUMNS = [
  { header: "Origen", weight: 1.1, text: (r: PreOrderListItem) => preOrderReference(r) },
  { header: "Cliente", weight: 1.4, text: clienteText },
  { header: "Seguimiento", weight: 1.2, text: (r: PreOrderListItem) => r.estatus_display },
  {
    header: "Material",
    weight: 0.7,
    text: (r: PreOrderListItem) => (isClosedPreOrderStatus(r.estatus) ? "" : (r.semaforo ?? "")),
  },
  { header: "Compromiso", weight: 0.9, text: (r: PreOrderListItem) => exportDate(r.fecha_compromiso) },
  { header: "Llega material", weight: 0.9, text: (r: PreOrderListItem) => exportDate(r.fecha_estimada_material) },
  { header: "Faltan", weight: 0.5, text: (r: PreOrderListItem) => String(r.materiales_faltantes ?? "") },
  { header: "Días aquí", weight: 0.5, text: (r: PreOrderListItem) => String(r.dias_en_estatus ?? "") },
  { header: "Piezas", weight: 0.6, text: (r: PreOrderListItem) => String(r.piezas_total) },
  { header: "OP", weight: 0.9, text: (r: PreOrderListItem) => r.op_folio ?? "" },
];

/** Pre-órdenes de la pestaña según `resumen-estatus/`. */
const tabCount = (
  summary: ReturnType<typeof usePreOrderStatusSummary>["data"],
  tab: PreOrderTab,
) => {
  if (!summary) return 0;
  if (tab === "urgentes") return summary.total.urgentes;
  const statuses: readonly string[] = tab === "curso" ? PRE_ORDER_OPEN_STATUSES : PRE_ORDER_CLOSED_STATUSES;
  return summary.por_estatus
    .filter((entry) => statuses.includes(entry.estatus))
    .reduce((sum, entry) => sum + entry.pre_ordenes, 0);
};

/**
 * Pre-órdenes de producción: bandeja compartida por almacén (valida
 * existencias), compras (surte faltantes) y producción (crea la OP).
 *
 * MODO SERVIDOR (EC-1047): pestaña en `?tab=`, búsqueda, orden y página en la
 * URL; la página la envuelve en `<Suspense>`. Los conteos de las pestañas salen
 * de `resumen-estatus/` con la misma búsqueda; cada pestaña es una tabla
 * propia (`key`).
 */
export function PreOrdersView() {
  const [tab, setTab] = useUrlListTab({ tabs: PRE_ORDER_TABS, defaultTab: PRE_ORDER_DEFAULT_TAB });
  return <PreOrdersTabTable key={tab} tab={tab} onTabChange={setTab} />;
}

function PreOrdersTabTable({ tab, onTabChange }: { tab: PreOrderTab; onTabChange: (tab: PreOrderTab) => void }) {
  const table = usePreOrdersTable(tab);
  const resumen = usePreOrderStatusSummary(preOrderResumenParams(table.criteria));
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const { data: session } = useSession();
  // Mismo permiso que el backend exige para el alta de resurtido.
  const canCreate = hasProductionPermission(session?.user, "OP", "C");
  const { exportCsv, exportPdf } = useListExport({
    getRows: table.fetchAllRows,
    columns: EXPORT_COLUMNS,
    title: "Pre-órdenes",
    fileName: "pre-ordenes",
    brand: "ERP LAZZAR · Producción",
    summary: (rows) => `${rows.length} pre-orden${rows.length === 1 ? "" : "es"}`,
  });

  return (
    <div className="h-full flex flex-col min-h-0 gap-3">
      <ListTabs
        ariaLabel="Vista de pre-órdenes"
        value={tab}
        onChange={onTabChange}
        isReady={resumen.hasLoaded}
        isUnavailable={resumen.isInitialError}
        tabs={PRE_ORDER_TABS.map((key) => ({
          key,
          label: key === "urgentes" ? "Urgentes" : key === "curso" ? "En curso" : "Completadas",
          count: tabCount(resumen.data, key),
        }))}
      />
      <div className="flex-1 min-h-0">
        <DataTable
          columns={columns}
          {...table.tableProps}
          // Invalida el PREFIJO: las tres pestañas, los conteos y el badge se
          // releen juntos.
          onRefetch={() => queryClient.invalidateQueries({ queryKey: PRE_ORDERS_KEY })}
          getRowId={(row) => String(row.id)}
          searchPlaceholder="Buscar por referencia, cliente, estatus u OP..."
          actionButton={
            <div className="flex items-center gap-2 shrink-0">
              <ListExportButtons
                subject="pre-órdenes"
                onExcel={() => void exportCsv()}
                onPdf={() => void exportPdf()}
                // Sin una primera respuesta (cargando o con error) no hay qué exportar.
                disabled={table.total === undefined || table.tableProps.isError}
              />
              {canCreate && (
                <Button variant="primary" rounded="full" onClick={() => setCreateOpen(true)}>
                  + Generar pre-orden
                </Button>
              )}
            </div>
          }
          fillHeight
          errorTitle="No se pudieron cargar las pre-órdenes"
          emptyMessage={tab === "urgentes" ? "Nada urgente. Todo va a tiempo." : "No hay pre-órdenes en esta vista."}
        />
      </div>
      <CreateResurtidoDialog open={createOpen} onOpenChange={setCreateOpen} />
    </div>
  );
}
