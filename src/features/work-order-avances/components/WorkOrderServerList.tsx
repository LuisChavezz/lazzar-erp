"use client";

import type { ComponentType, ReactNode, SVGProps } from "react";
import { keepPreviousData, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/src/components/DataTable";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { ListTabs } from "@/src/components/ListTabs";
import { SectionErrorNotice } from "@/src/components/SectionErrorNotice";
import type { ColumnFilterOption } from "@/src/components/ColumnHeaderFilter";
import KpiGrid, { KpiGridSkeleton, type KpiItem } from "@/src/components/KpiGrid";
import { ClipboardListIcon, LayersIcon, PedidosIcon } from "@/src/components/Icons";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { useListExport } from "@/src/hooks/useListExport";
import { useServerTable } from "@/src/hooks/useServerTable";
import { useUrlListTab } from "@/src/hooks/useUrlListTab";
import { getOrderStatusSummary } from "@/src/features/manufacturing/services/actions";
import type {
  OrderStatusSummary,
  OrderSummarySection,
} from "@/src/features/manufacturing/interfaces/orderStatusSummary.interface";
import { formatQuantityValue } from "@/src/utils/formatCurrency";
import { tabStatusCount } from "@/src/utils/tabStatusCount";
import type { ListExportColumn } from "@/src/utils/listExport";
import {
  limitOffsetAdapter,
  type PaginatedListResponse,
  type ServerListAdapter,
} from "@/src/utils/serverListAdapters";
import type { ServerTableDefinition } from "@/src/utils/serverTableParams";
import { WorkOrderListContext } from "./WorkOrderHeaderFilters";
import {
  WORK_ORDER_DEFAULT_TAB,
  WORK_ORDER_TABS,
  workOrderListRequest,
  workOrderResumenParams,
  type WorkOrderListConfig,
  type WorkOrderTab,
} from "../constants/workOrderListTable";

/** Lo que cada listado (OB, OR, OCM) declara para montarse en modo servidor. */
export interface WorkOrderListScreen<Row> {
  config: WorkOrderListConfig;
  /** Definición de cada pestaña (`workOrderListTables(config)`, a nivel de módulo). */
  tables: Record<WorkOrderTab, ServerTableDefinition>;
  /** Sección del `resumen/` (`getOrderStatusSummary`). */
  section: Exclude<OrderSummarySection, "op">;
  /** Prefijo de la lista: alta, cancelación, avances y cambios de estatus ya lo invalidan. */
  queryKey: readonly [string];
  fetchPage: (params: Readonly<Record<string, string | number>>) => Promise<PaginatedListResponse<Row>>;
  /**
   * Columnas: una constante de MÓDULO, con encabezados de módulo
   * (`WorkOrderHeaderFilters`). Lo que depende de la vista (detalle, estatus de
   * la pestaña) lo leen de `WorkOrderListContext`.
   */
  columns: ColumnDef<Row>[];
  /** Opción del filtro de estatus para un código (etiqueta y punto del badge). */
  statusOption: (code: string) => ColumnFilterOption;
  exportColumns: readonly ListExportColumn<Row>[];
  stats: { icon: ComponentType<SVGProps<SVGSVGElement>>; piezasLabel: string };
  texts: {
    /** "órdenes de bordado": toasts, exportación y aria. */
    subject: string;
    exportTitle: string;
    fileName: string;
    searchPlaceholder: string;
    emptyMessage: string;
    errorTitle: string;
  };
}

/** Tarjetas de KPIs del conjunto filtrado (`total` del `resumen/`). */
function WorkOrderStats({
  total,
  icon,
  piezasLabel,
  isFiltered,
}: {
  total: OrderStatusSummary["total"];
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  piezasLabel: string;
  isFiltered: boolean;
}) {
  const cards: KpiItem[] = [
    {
      label: "Total de Órdenes",
      value: String(total.ordenes),
      icon,
      iconBgClass: "bg-sky-50 dark:bg-sky-500/10",
      iconClass: "text-sky-500",
      trendLabel: isFiltered ? "Con los filtros" : "Todas",
      status: "neutral",
    },
    {
      label: "Total de Prendas",
      value: formatQuantityValue(total.cantidad_programada),
      icon: LayersIcon,
      iconBgClass: "bg-emerald-50 dark:bg-emerald-500/10",
      iconClass: "text-emerald-500",
      subLabel: piezasLabel,
    },
    {
      label: "Renglones de Detalle",
      value: String(total.partidas ?? 0),
      icon: ClipboardListIcon,
      iconBgClass: "bg-amber-50 dark:bg-amber-500/10",
      iconClass: "text-amber-500",
      subLabel: "Combinaciones producto/talla",
    },
    {
      label: "Pedidos Distintos",
      value: String(total.pedidos ?? 0),
      icon: PedidosIcon,
      iconBgClass: "bg-violet-50 dark:bg-violet-500/10",
      iconClass: "text-violet-500",
      subLabel: "Pedidos que abarca el listado",
    },
  ];
  return <KpiGrid items={cards} />;
}

// A nivel de módulo: una referencia estable entre renders (las tres listas
// paginan con `limit`/`offset` y responden `{ count, next, previous, results }`).
const workOrderAdapter = limitOffsetAdapter<{ id: number }>();


/**
 * Listado de OB, OR u OCM en MODO SERVIDOR (EC-1047): pestaña en `?tab=`,
 * filtros, búsqueda, orden y página en la URL; la página que lo monta lo
 * envuelve en `<Suspense>`. Las pestañas y las tarjetas cuentan con el
 * `resumen/` de la sección y los MISMOS criterios que la tabla, salvo el
 * estatus (que es lo que reparte en pestañas). Cada pestaña es una tabla
 * propia (`key`), con su llave bajo el prefijo de la lista.
 */
export function WorkOrderServerList<Row extends { id: number }>({
  screen,
  onViewDetails,
  actionButton,
}: {
  screen: WorkOrderListScreen<Row>;
  onViewDetails: (id: number) => void;
  actionButton?: ReactNode;
}) {
  const [tab, setTab] = useUrlListTab({
    tabs: WORK_ORDER_TABS,
    defaultTab: WORK_ORDER_DEFAULT_TAB,
    // El estatus del encabezado es uno de la pestaña: no pasa a la otra.
    resetKeys: [screen.config.statusParam],
  });
  return (
    <WorkOrderTabTable
      key={tab}
      tab={tab}
      onTabChange={setTab}
      screen={screen}
      onViewDetails={onViewDetails}
      actionButton={actionButton}
    />
  );
}

function WorkOrderTabTable<Row extends { id: number }>({
  tab,
  onTabChange,
  screen,
  onViewDetails,
  actionButton,
}: {
  tab: WorkOrderTab;
  onTabChange: (tab: WorkOrderTab) => void;
  screen: WorkOrderListScreen<Row>;
  onViewDetails: (id: number) => void;
  actionButton?: ReactNode;
}) {
  const { config, texts } = screen;
  const queryClient = useQueryClient();
  const table = useServerTable({
    definition: screen.tables[tab],
    queryKey: [...screen.queryKey, tab],
    queryFn: (params) => screen.fetchPage(workOrderListRequest(config, tab, params)),
    adapter: workOrderAdapter as unknown as ServerListAdapter<PaginatedListResponse<Row>, Row>,
    toastId: `${screen.section}-list-refetch-error`,
    refetchErrorMessage: `No se pudieron actualizar las ${texts.subject}. Se muestran los datos anteriores.`,
    loadErrorMessage: `No se pudieron cargar las ${texts.subject}.`,
    // La lista y el resumen se releen juntos al montar: así la pestaña cuenta
    // lo mismo que muestra la tabla.
    refetchOnMount: "always",
  });

  const resumenParams = workOrderResumenParams(config, table.criteria);
  const resumen = useGuardedQuery(
    {
      queryKey: [...screen.queryKey, "resumen", resumenParams],
      queryFn: () => getOrderStatusSummary(screen.section, resumenParams),
      // Al cambiar de filtro, los números anteriores se quedan hasta que llegan los nuevos.
      placeholderData: keepPreviousData,
      refetchOnMount: "always",
    },
    { toastId: `${screen.section}-list-resumen-refetch-error` },
  );

  const { exportCsv, exportPdf } = useListExport({
    getRows: table.fetchAllRows,
    columns: screen.exportColumns,
    title: texts.exportTitle,
    fileName: texts.fileName,
    brand: "ERP LAZZAR · Producción",
    summary: (rows) => `${rows.length} ${rows.length === 1 ? "orden" : "órdenes"}`,
  });

  const statusOptions = config.tabStatuses[tab].map(screen.statusOption);
  const summary = resumen.data;
  // Con estatus en el encabezado, cada pestaña cuenta solo los elegidos que le
  // pertenecen (0 si ninguno): así la pestaña abierta coincide con la tabla.
  const selectedStatuses = table.state.filters[config.statusParam] as string[] | undefined;
  const countOf = (key: WorkOrderTab) =>
    tabStatusCount(
      (summary?.por_estatus ?? []).map((entry) => ({ estatus: String(entry.estatus), count: entry.ordenes })),
      config.tabStatuses[key],
      selectedStatuses,
    );

  return (
    <div className="space-y-6">
      {summary ? (
        <WorkOrderStats
          total={summary.total}
          icon={screen.stats.icon}
          piezasLabel={screen.stats.piezasLabel}
          isFiltered={table.hasActiveCriteria}
        />
      ) : resumen.isInitialError ? (
        <SectionErrorNotice
          title="Indicadores no disponibles"
          message={`No se pudieron cargar los totales de ${texts.subject}.`}
          onRetry={() => void resumen.refetch()}
          isRetrying={resumen.isFetching}
        />
      ) : (
        <KpiGridSkeleton count={4} />
      )}

      <ListTabs
        ariaLabel={`Vista de ${texts.subject}`}
        value={tab}
        onChange={onTabChange}
        isReady={resumen.hasLoaded}
        isUnavailable={resumen.isInitialError}
        tabs={[
          { key: "curso", label: "En curso", count: countOf("curso") },
          { key: "terminadas", label: "Terminadas", count: countOf("terminadas") },
        ]}
      />
      <WorkOrderListContext value={{ onViewDetails, statusOptions }}>
      <DataTable
        columns={screen.columns}
        {...table.tableProps}
        // Invalida el PREFIJO: las dos pestañas, el resumen (también el del
        // dashboard) y la lista vuelven a leerse juntos.
        onRefetch={() => queryClient.invalidateQueries({ queryKey: screen.queryKey })}
        getRowId={(row) => String(row.id)}
        searchPlaceholder={texts.searchPlaceholder}
        emptyMessage={texts.emptyMessage}
        actionButton={
          <div className="flex items-center gap-2 shrink-0">
            <ListExportButtons
              subject={texts.subject}
              onExcel={() => void exportCsv()}
              onPdf={() => void exportPdf()}
              // Sin una primera respuesta (cargando o con error) no hay qué exportar.
              disabled={table.total === undefined || table.tableProps.isError}
            />
            {actionButton}
          </div>
        }
        errorTitle={texts.errorTitle}
        loadingAriaLabel={`Cargando ${texts.subject}`}
      />
      </WorkOrderListContext>
    </div>
  );
}
