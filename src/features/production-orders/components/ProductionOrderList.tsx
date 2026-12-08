"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import { DataTable } from "@/src/components/DataTable";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { ListTabs } from "@/src/components/ListTabs";
import { useListExport } from "@/src/hooks/useListExport";
import { useUrlListTab } from "@/src/hooks/useUrlListTab";
import { exportDate, exportNum } from "@/src/utils/listExport";
import { canAccessRoute } from "@/src/utils/routeAccess";
import { productionOrderStatusEntry } from "../constants/productionOrderStatus";
import {
  PRODUCTION_ORDER_DEFAULT_TAB,
  PRODUCTION_ORDER_TAB_STATUSES,
  PRODUCTION_ORDER_TABS,
  productionOrderResumenParams,
  type ProductionOrderTab,
} from "../constants/productionOrdersTable";
import { PRODUCTION_ORDER_COLUMNS, ProductionOrderListContext } from "./ProductionOrderColumns";
import { WorkOrderListContext } from "@/src/features/work-order-avances/components/WorkOrderHeaderFilters";
import { tabStatusCount } from "@/src/utils/tabStatusCount";
import { useProductionOrdersSummary, useProductionOrdersTable } from "../hooks/useProductionOrdersTable";
import type { ProductionOrderListItem } from "../interfaces/production-order.interface";
import { opListPedidoRefs, pedidoRefLabel } from "../utils/opPedidos";
import { productionOrderKpisQueryKey } from "../hooks/useProductionOrderKpis";
import { ProductionOrderKpisSection } from "./ProductionOrderKpisSection";
import { ProductionOrderCriticalPathDialog } from "@/src/features/production-order-critical-path/components/ProductionOrderCriticalPathDialog";
import type { CriticalPathTarget } from "@/src/features/production-order-critical-path/interfaces/production-order-critical-path.interface";
import { productionOrderDetailPath } from "@/src/constants/workOrderRoutes";

/** Pre-órdenes: de ahí nace toda OP ("Crear OP"). */
const PRE_ORDERS_PATH = "/manufacturing/pre-orders";

const EXPORT_COLUMNS = [
  { header: "Folio OP", weight: 1.1, text: (r: ProductionOrderListItem) => r.folio_op },
  {
    header: "Estatus",
    weight: 0.9,
    text: (r: ProductionOrderListItem) => productionOrderStatusEntry(r.estatus_op, r.estatus_op_display).label,
  },
  {
    header: "Pedido",
    weight: 1.2,
    text: (r: ProductionOrderListItem) => opListPedidoRefs(r).map(pedidoRefLabel).join(", "),
  },
  {
    header: "Centro de confección",
    weight: 1.2,
    text: (r: ProductionOrderListItem) => (r.centro_confeccion === null ? "Interno" : (r.centro_confeccion?.nombre ?? "")),
  },
  { header: "Fecha pedido", weight: 0.8, text: (r: ProductionOrderListItem) => exportDate(r.fecha_pedido) },
  { header: "Vence", weight: 0.8, text: (r: ProductionOrderListItem) => exportDate(r.fecha_vence) },
  { header: "Cantidad", weight: 0.6, text: (r: ProductionOrderListItem) => String(exportNum(r.cantidad_total)) },
  { header: "Fecha inicio", weight: 0.8, text: (r: ProductionOrderListItem) => exportDate(r.fecha_inicio) },
  { header: "Fecha fin", weight: 0.8, text: (r: ProductionOrderListItem) => exportDate(r.fecha_fin) },
];

/**
 * Lista principal de órdenes de producción, en MODO SERVIDOR (EC-1047):
 * pestaña (`?tab=`, lista de `estatus_op`), estatus del encabezado, búsqueda,
 * orden y página (`page`/`page_size`) en la URL; la página la envuelve en
 * `<Suspense>`. Los conteos de las pestañas salen del `resumen/` de OP con los
 * mismos criterios.
 *
 * "Ver detalle" NAVEGA a `/manufacturing/production-orders/[id]`
 * (`ProductionOrderPageContent`) en vez de abrir un diálogo montado por fila.
 *
 * Sin alta manual: el backend la deshabilitó (`create` responde 405 y
 * `onboarding/` solo admite GET). Toda OP nace de una pre-orden lista con
 * "Crear OP", así que la barra solo lo indica.
 */
export function ProductionOrderList() {
  const [tab, setTab] = useUrlListTab({
    tabs: PRODUCTION_ORDER_TABS,
    defaultTab: PRODUCTION_ORDER_DEFAULT_TAB,
    // El estatus del encabezado es uno de la pestaña: no pasa a la otra.
    resetKeys: ["estatus_op"],
  });
  // OP cuya ruta crítica está abierta. Se guarda la FOTO (id, folio y estatus) de la
  // apertura y no se resuelve contra el listado: la ruta crítica no depende de
  // la fila, así que un refetch del listado no debe cerrar el diálogo.
  const [criticalPathTarget, setCriticalPathTarget] = useState<CriticalPathTarget | null>(null);

  return (
    <div className="space-y-6">
      {/* Indicadores con consulta PROPIA (no se derivan del listado): cargan y
          fallan dentro de la sección, así que la tabla y su toolbar no
          dependen de ellos. Sin gate de permiso: la ruta ya exige
          `R-PRODUCCION-OP` (`routePermissions`). */}
      <ProductionOrderKpisSection />

      <ProductionOrdersTabTable key={tab} tab={tab} onTabChange={setTab} onOpenCriticalPath={setCriticalPathTarget} />

      {/* Montado solo mientras está abierto: cada apertura pide una lectura
          fresca de la ruta crítica. */}
      {criticalPathTarget && (
        <ProductionOrderCriticalPathDialog
          key={criticalPathTarget.opId}
          target={criticalPathTarget}
          onClose={() => setCriticalPathTarget(null)}
        />
      )}
    </div>
  );
}

function ProductionOrdersTabTable({
  tab,
  onTabChange,
  onOpenCriticalPath,
}: {
  tab: ProductionOrderTab;
  onTabChange: (tab: ProductionOrderTab) => void;
  onOpenCriticalPath: (target: CriticalPathTarget) => void;
}) {
  const router = useRouter();
  // El enlace a Pre-órdenes solo se ofrece si el usuario puede abrirla (misma
  // regla que el proxy); si no, queda el texto.
  const { data: session } = useSession();
  const canOpenPreOrders = canAccessRoute(PRE_ORDERS_PATH, session?.user);
  const table = useProductionOrdersTable(tab);
  const resumen = useProductionOrdersSummary(productionOrderResumenParams(table.criteria));
  const queryClient = useQueryClient();
  const { exportCsv, exportPdf } = useListExport({
    getRows: table.fetchAllRows,
    columns: EXPORT_COLUMNS,
    title: "Órdenes de Producción",
    fileName: "ordenes-produccion",
    brand: "ERP LAZZAR · Producción",
    summary: (rows) => `${rows.length} ${rows.length === 1 ? "orden" : "órdenes"}`,
  });
  const statusOptions = PRODUCTION_ORDER_TAB_STATUSES[tab].map((code) => {
    const entry = productionOrderStatusEntry(Number(code));
    return { value: code, label: entry.label, dotClassName: entry.dot };
  });
  // Con estatus en el encabezado, cada pestaña cuenta solo los elegidos que le
  // pertenecen (0 si ninguno): la pestaña abierta coincide con la tabla.
  const tabCount = (key: ProductionOrderTab) =>
    tabStatusCount(
      (resumen.data?.por_estatus ?? []).map((entry) => ({ estatus: String(entry.estatus), count: entry.ordenes })),
      PRODUCTION_ORDER_TAB_STATUSES[key],
      table.state.filters.estatus_op,
    );

  return (
    <div className="flex flex-col gap-3">
      <ListTabs
        ariaLabel="Vista de órdenes de producción"
        value={tab}
        onChange={onTabChange}
        isReady={resumen.hasLoaded}
        isUnavailable={resumen.isInitialError}
        tabs={[
          { key: "curso", label: "En curso", count: tabCount("curso") },
          { key: "terminadas", label: "Terminadas", count: tabCount("terminadas") },
        ]}
      />
      <WorkOrderListContext
        value={{ onViewDetails: (id) => router.push(productionOrderDetailPath(id)), statusOptions }}
      >
      <ProductionOrderListContext
        value={{
          onOpenCriticalPath: (row) =>
            onOpenCriticalPath({ opId: row.op_id, folio: row.folio_op, estatusOp: row.estatus_op }),
        }}
      >
      <DataTable
        columns={PRODUCTION_ORDER_COLUMNS}
        {...table.tableProps}
        // Invalida el PREFIJO (las dos pestañas, los conteos y los demás
        // consumidores del listado) y los indicadores, que tienen llave propia:
        // tarjetas y tabla muestran el mismo momento.
        onRefetch={() =>
          Promise.all([
            queryClient.invalidateQueries({ queryKey: ["production-orders"] }),
            queryClient.invalidateQueries({ queryKey: productionOrderKpisQueryKey }),
          ])
        }
        getRowId={(row) => String(row.op_id)}
        searchPlaceholder="Buscar folio, pedido o centro de confección..."
        errorTitle="Error al cargar las órdenes de producción"
        loadingAriaLabel="Cargando órdenes de producción"
        actionButton={
          <div className="flex items-center gap-3 shrink-0">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Las OP se crean desde{" "}
              {canOpenPreOrders ? (
                <Link
                  href={PRE_ORDERS_PATH}
                  className="font-semibold text-sky-600 dark:text-sky-400 hover:underline"
                >
                  Pre-órdenes
                </Link>
              ) : (
                "Pre-órdenes"
              )}{" "}
              → «Crear OP».
            </p>
            <ListExportButtons
              subject="órdenes de producción"
              onExcel={() => void exportCsv()}
              onPdf={() => void exportPdf()}
              // Sin una primera respuesta (cargando o con error) no hay qué exportar.
              disabled={table.total === undefined || table.tableProps.isError}
            />
          </div>
        }
      />
      </ProductionOrderListContext>
      </WorkOrderListContext>
    </div>
  );
}
