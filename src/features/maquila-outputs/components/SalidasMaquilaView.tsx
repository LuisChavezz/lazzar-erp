"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { DataTable } from "@/src/components/DataTable";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { ListTabs } from "@/src/components/ListTabs";
import { useListExport } from "@/src/hooks/useListExport";
import { useUrlListTab } from "@/src/hooks/useUrlListTab";
import { exportAmount, exportDate, exportNum } from "@/src/utils/listExport";
import { useSalidaMaquilaAccess } from "../hooks/useSalidaMaquilaAccess";
import { useSalidasMaquilaSummary, useSalidasMaquilaTable } from "../hooks/useSalidasMaquilaTable";
import {
  SALIDA_MAQUILA_DEFAULT_TAB,
  SALIDA_MAQUILA_TAB_ESTATUS,
  SALIDA_MAQUILA_TABS,
  SALIDAS_MAQUILA_KEY,
  SALIDAS_MAQUILA_TABLE,
  SALIDAS_MAQUILA_TABLE_WITH_TOTAL,
  salidaMaquilaResumenParams,
  type SalidaMaquilaTab,
} from "../constants/salidasMaquilaTable";
import { salidaMaquilaFolio, salidaMaquilaOrigenRef, salidaMaquilaSupplierLabel } from "../constants/salidaMaquilaOrigen";
import { SALIDA_MAQUILA_STATUS_CONFIG } from "../constants/salidaMaquilaStatus";
import type { SalidaMaquilaListItem } from "../interfaces/salida-maquila.interface";
import { getSalidaMaquilaColumns } from "./SalidaMaquilaColumns";
import { SalidaMaquilaDetailDialog } from "./SalidaMaquilaDetailDialog";
import { SalidasMaquilaFilters } from "./SalidasMaquilaFilters";

const TAB_LABELS: Record<SalidaMaquilaTab, string> = {
  maquila: "En maquila",
  recibidas: "Recibidas",
  canceladas: "Canceladas",
};

const exportColumns = (canSeeAmounts: boolean) => [
  { header: "Folio", weight: 1.4, text: (s: SalidaMaquilaListItem) => salidaMaquilaFolio(s) },
  {
    header: "Estatus",
    weight: 0.8,
    text: (s: SalidaMaquilaListItem) => SALIDA_MAQUILA_STATUS_CONFIG[s.estatus]?.label ?? s.estatus,
  },
  { header: "Origen", weight: 1, text: (s: SalidaMaquilaListItem) => salidaMaquilaOrigenRef(s)?.folio ?? "" },
  { header: salidaMaquilaSupplierLabel(null), weight: 1.4, text: (s: SalidaMaquilaListItem) => s.centro_confeccion_nombre ?? "" },
  { header: "Envío", weight: 0.8, text: (s: SalidaMaquilaListItem) => exportDate(s.fecha_envio) },
  { header: "Compromiso", weight: 0.8, text: (s: SalidaMaquilaListItem) => exportDate(s.fecha_compromiso) },
  { header: "Piezas", weight: 0.6, text: (s: SalidaMaquilaListItem) => String(exportNum(s.total_piezas)) },
  { header: "Recepción", weight: 0.8, text: (s: SalidaMaquilaListItem) => s.recepcion_folio ?? "" },
  ...(canSeeAmounts
    ? [{ header: "Total", weight: 0.8, text: (s: SalidaMaquilaListItem) => exportAmount(s.total) }]
    : []),
];

/**
 * Salidas a maquila (SM): lo que está con un maquilero o bordador, lo ya recibido y lo
 * cancelado. Las SM se generan desde el detalle de la OP, la OB o la OR.
 *
 * MODO SERVIDOR (EC-1047): pestaña (`?tab=`, un `estatus`), filtros de la barra
 * (origen, OP, maquilero), búsqueda, orden y página en la URL; la página la
 * envuelve en `<Suspense>`. Los conteos de las pestañas salen de `resumen/` con
 * los mismos criterios.
 *
 * Mientras la sesión carga, el permiso de costos está PENDIENTE: la tabla se
 * queda cargando (sin consultar), porque de él dependen la columna Total y si
 * se puede ordenar por ella (sin el permiso, el backend responde 400).
 */
export function SalidasMaquilaView() {
  const [tab, setTab] = useUrlListTab({ tabs: SALIDA_MAQUILA_TABS, defaultTab: SALIDA_MAQUILA_DEFAULT_TAB });
  const { amounts, canWrite } = useSalidaMaquilaAccess();
  const [openId, setOpenId] = useState<number | null>(null);

  return (
    <div className="space-y-6">
      {amounts === "pending" ? (
        <DataTable
          columns={getSalidaMaquilaColumns(setOpenId, true)}
          data={[]}
          isLoading
          loadingAriaLabel="Cargando salidas a maquila"
        />
      ) : (
        <SalidasMaquilaTabTable
          // Con o sin costos cambia la definición (orden por `total`).
          key={`${tab}-${amounts}`}
          tab={tab}
          onTabChange={setTab}
          canSeeAmounts={amounts === "allowed"}
          onView={setOpenId}
        />
      )}
      <SalidaMaquilaDetailDialog
        id={openId}
        onClose={() => setOpenId(null)}
        canWrite={canWrite}
        canSeeAmounts={amounts === "allowed"}
      />
    </div>
  );
}

function SalidasMaquilaTabTable({
  tab,
  onTabChange,
  canSeeAmounts,
  onView,
}: {
  tab: SalidaMaquilaTab;
  onTabChange: (tab: SalidaMaquilaTab) => void;
  canSeeAmounts: boolean;
  onView: (id: number) => void;
}) {
  const queryClient = useQueryClient();
  const table = useSalidasMaquilaTable(tab, canSeeAmounts ? SALIDAS_MAQUILA_TABLE_WITH_TOTAL : SALIDAS_MAQUILA_TABLE);
  const resumen = useSalidasMaquilaSummary(salidaMaquilaResumenParams(table.criteria));
  const { exportCsv, exportPdf } = useListExport({
    getRows: table.fetchAllRows,
    columns: exportColumns(canSeeAmounts),
    title: "Salidas a maquila",
    fileName: "salidas-maquila",
    brand: "ERP LAZZAR · Producción",
    summary: (rows) => `${rows.length} salida${rows.length === 1 ? "" : "s"}`,
  });
  const filters = table.state.filters;
  const hasActiveFilters = Object.keys(filters).length > 0;
  const countOf = (key: SalidaMaquilaTab) =>
    resumen.data?.por_estatus.find((entry) => entry.estatus === SALIDA_MAQUILA_TAB_ESTATUS[key])?.salidas ?? 0;

  return (
    <>
      <SalidasMaquilaFilters
        filters={filters}
        setFilter={table.setFilter}
        hasActiveFilters={hasActiveFilters}
        // Solo las claves de la barra: la búsqueda de la tabla se conserva.
        onClearFilters={() => {
          table.setFilter("origen", undefined);
          table.setFilter("op", undefined);
          table.setFilter("centro_confeccion", undefined);
        }}
        opFolioFromRows={table.rows.find((s) => s.op === filters.op)?.op_folio ?? null}
        rowsLoaded={table.total !== undefined}
      />
      <ListTabs
        ariaLabel="Vista de salidas a maquila"
        value={tab}
        onChange={onTabChange}
        isReady={resumen.hasLoaded}
        isUnavailable={resumen.isInitialError}
        tabs={SALIDA_MAQUILA_TABS.map((key) => ({ key, label: TAB_LABELS[key], count: countOf(key) }))}
      />
      <DataTable
        columns={getSalidaMaquilaColumns(onView, canSeeAmounts)}
        {...table.tableProps}
        // Invalida el PREFIJO: las tres pestañas y los conteos (también las
        // secciones de SM de los detalles en caché).
        onRefetch={() => queryClient.invalidateQueries({ queryKey: SALIDAS_MAQUILA_KEY })}
        searchPlaceholder="Buscar folio, OP/OB/OR, maquilero, bordador o recepción..."
        getRowId={(row) => String(row.id)}
        actionButton={
          <ListExportButtons
            subject="salidas a maquila"
            onExcel={() => void exportCsv()}
            onPdf={() => void exportPdf()}
            // Sin una primera respuesta (cargando o con error) no hay qué exportar.
            disabled={table.total === undefined || table.tableProps.isError}
          />
        }
        emptyMessage={
          table.hasActiveCriteria
            ? "No hay salidas con estos filtros en esta vista."
            : tab === "maquila"
              ? "No hay prendas en maquila. Genera una salida desde el detalle de la OP, OB u OR."
              : "No hay salidas en esta vista."
        }
        errorTitle="Error al cargar las salidas a maquila"
        loadingAriaLabel="Cargando salidas a maquila"
      />
    </>
  );
}
