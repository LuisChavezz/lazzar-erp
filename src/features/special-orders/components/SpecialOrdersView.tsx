"use client";

import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { DataTable } from "@/src/components/DataTable";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { ListTabs } from "@/src/components/ListTabs";
import { useListExport } from "@/src/hooks/useListExport";
import { useUrlListTab } from "@/src/hooks/useUrlListTab";
import { getPedidoClasificacionLabel } from "@/src/features/orders/constants/pedidoStatus";
import { exportDate } from "@/src/utils/listExport";
import { useSpecialOrdersSummary, useSpecialOrdersTable } from "../hooks/useSpecialOrders";
import {
  SPECIAL_ORDER_DEFAULT_TAB,
  SPECIAL_ORDER_TABS,
  SPECIAL_ORDERS_KEY,
  specialOrderResumenParams,
  type SpecialOrderTab,
} from "../constants/specialOrdersTable";
import type { SpecialOrderListItem } from "../interfaces/special-order.interface";
import { isAtrasadoActivo } from "../utils/specialOrderAlert";
import { getSpecialOrderColumns } from "./SpecialOrderColumns";
import { SpecialOrdersTableContext } from "./SpecialOrderHeaderFilters";
import { getSiguientePaso } from "./SpecialOrderPriorityCells";

const EXPORT_COLUMNS = [
  { header: "Folio", weight: 1.1, text: (o: SpecialOrderListItem) => o.folio || `Pedido #${o.id}` },
  { header: "Alerta", weight: 0.7, text: (o: SpecialOrderListItem) => (isAtrasadoActivo(o) ? "Atrasado" : "") },
  { header: "Cliente", weight: 1.5, text: (o: SpecialOrderListItem) => o.cliente_nombre ?? "" },
  { header: "Clasificación", weight: 1, text: (o: SpecialOrderListItem) => getPedidoClasificacionLabel(o.clasificacion) },
  { header: "Entrega", weight: 0.9, text: (o: SpecialOrderListItem) => exportDate(o.fecha_compromiso) },
  { header: "Piezas", weight: 0.6, text: (o: SpecialOrderListItem) => String(o.piezas_total ?? "") },
  { header: "Siguiente paso", weight: 1, text: (o: SpecialOrderListItem) => getSiguientePaso(o)?.label ?? "" },
  { header: "Pre-orden", weight: 1, text: (o: SpecialOrderListItem) => o.pre_orden?.estatus_display ?? "" },
  {
    header: "SKU",
    weight: 0.7,
    text: (o: SpecialOrderListItem) =>
      o.tallas_total !== undefined && o.tallas_con_sku !== undefined ? `${o.tallas_con_sku}/${o.tallas_total}` : "",
  },
  { header: "Fecha confirmada", weight: 0.9, text: (o: SpecialOrderListItem) => exportDate(o.fecha_confirmacion) },
];

/**
 * Vista de "Fabricación especial" (solo lectura): pedidos con al menos una línea
 * de muestra, para que Producción vea qué hay que fabricar fuera de catálogo.
 *
 * MODO SERVIDOR (EC-1047): pestaña en `?tab=` (`completo`), filtros de
 * encabezado, búsqueda, orden y página en la URL; la página la envuelve en
 * `<Suspense>`. Por defecto los atrasados primero (`-atrasado`). Los conteos
 * de las pestañas y de atrasados salen de `resumen/` con los mismos criterios.
 * "Ver detalle" NAVEGA a `/manufacturing/special-orders/[id]`.
 */
export function SpecialOrdersView() {
  const [tab, setTab] = useUrlListTab({ tabs: SPECIAL_ORDER_TABS, defaultTab: SPECIAL_ORDER_DEFAULT_TAB });
  return <SpecialOrdersTabTable key={tab} tab={tab} onTabChange={setTab} />;
}

function SpecialOrdersTabTable({
  tab,
  onTabChange,
}: {
  tab: SpecialOrderTab;
  onTabChange: (tab: SpecialOrderTab) => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const table = useSpecialOrdersTable(tab);
  const resumen = useSpecialOrdersSummary(specialOrderResumenParams(table.criteria));
  const { exportCsv, exportPdf } = useListExport({
    getRows: table.fetchAllRows,
    columns: EXPORT_COLUMNS,
    title: "Fabricación especial",
    fileName: "fabricacion-especial",
    brand: "ERP LAZZAR · Producción",
    summary: (rows) => `${rows.length} pedido${rows.length === 1 ? "" : "s"}`,
  });
  const columns = getSpecialOrderColumns({
    onViewDetail: (id) => router.push(`/manufacturing/special-orders/${id}`),
  });
  const atrasados = resumen.data?.atrasados ?? 0;

  return (
    <div className="h-full flex flex-col min-h-0 gap-3">
      <div className="flex flex-wrap items-center gap-3">
        {/* En proceso / Completos: los terminados no estorban, pero siguen a un clic. */}
        <ListTabs
          ariaLabel="Vista de fabricación especial"
          value={tab}
          onChange={onTabChange}
          isReady={resumen.hasLoaded}
          isUnavailable={resumen.isInitialError}
          tabs={[
            { key: "proceso", label: "En proceso", count: resumen.data?.en_proceso ?? 0 },
            { key: "completos", label: "Completos", count: resumen.data?.completos ?? 0 },
          ]}
        />
        {/* Atrasados de las dos pestañas con los filtros vigentes (alerta de 24 h). */}
        {resumen.hasLoaded && atrasados > 0 && (
          <span className="rounded-full bg-red-50 dark:bg-red-500/10 px-3 py-1 text-xs font-semibold text-red-700 dark:text-red-400 tabular-nums">
            {atrasados} {atrasados === 1 ? "atrasado" : "atrasados"}
          </span>
        )}
      </div>

      <div className="flex-1 min-h-0">
        <SpecialOrdersTableContext value={{ tab, criteria: table.criteria }}>
          <DataTable
            columns={columns}
            {...table.tableProps}
            // Invalida el PREFIJO: las dos pestañas, los conteos y los clientes.
            onRefetch={() => queryClient.invalidateQueries({ queryKey: SPECIAL_ORDERS_KEY })}
            getRowId={(row) => String(row.id)}
            searchPlaceholder="Buscar por folio, cliente, OB/OR/OCM u OP..."
            fillHeight
            actionButton={
              <ListExportButtons
                subject="pedidos especiales"
                onExcel={() => void exportCsv()}
                onPdf={() => void exportPdf()}
                // Sin una primera respuesta (cargando o con error) no hay qué exportar.
                disabled={table.total === undefined || table.tableProps.isError}
              />
            }
            emptyMessage={
              tab === "completos"
                ? "Aún no hay pedidos con todos sus SKU generados."
                : "No hay pedidos de fabricación especial por atender."
            }
            errorTitle="Error al cargar los pedidos especiales"
            loadingAriaLabel="Cargando pedidos especiales"
          />
        </SpecialOrdersTableContext>
      </div>
    </div>
  );
}
