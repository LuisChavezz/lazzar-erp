"use client";

import { useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useQueryClient } from "@tanstack/react-query";
import { DataTable, type DataTableHandle } from "@/src/components/DataTable";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { useListExport } from "@/src/hooks/useListExport";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import { ListTabs } from "@/src/components/ListTabs";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { hasPermission } from "@/src/utils/permissions";
import { useQualityInspectionOnboarding } from "../hooks/useQualityInspectionOnboarding";
import {
  fetchAllInspectionsInView,
  useQualityInspectionsResumen,
  useQualityInspectionsTable,
} from "../hooks/useQualityInspectionsTable";
import {
  parseQualityTab,
  QUALITY_DEFAULT_TAB,
  QUALITY_INSPECTIONS_FILTROS_KEY,
  QUALITY_INSPECTIONS_KEY,
  QUALITY_INSPECTIONS_RESUMEN_KEY,
  QUALITY_TAB_PARAM,
  type QualityTab,
} from "../constants/qualityInspectionsTable";
import { QUALITY_TIPO_LABEL } from "../constants/qualityResultado";
import {
  getQualityDoneColumns,
  getQualityPendingColumns,
  qualityPedidos,
  toQualityDoneRow,
  type QualityPendingRow,
} from "./QualityInspectionColumns";
import { QualityFilterMemoryProvider } from "./QualityFilterMemory";
import { QualityInspectionDialog } from "./QualityInspectionDialog";
import { PendingCreateNotice } from "@/src/components/PendingCreateNotice";
import { QUALITY_PENDING_LIST_NOTE_ID } from "../constants/qualityPendingCreate";
import {
  useQualityInspectionPendingCreate,
  type QualityInspectionPendingCreate,
  type QualityRetryTarget,
} from "../hooks/useCreateQualityInspection";
import { QualityInspectionResultDialog } from "./QualityInspectionResultDialog";
import { isQualityInspectionRevertible } from "../utils/qualityRevertAction";
import { QUALITY_DONE_EXPORT_COLUMNS, QUALITY_PENDING_EXPORT_COLUMNS } from "../utils/qualityExport";
import type { QualityInspection, QualityPendingReception } from "../interfaces/quality-inspection.interface";
import { localMonthFilterValue } from "@/src/utils/columnFilterOptions";
import { SUPPLIER_RETURN_WRITE_PERMISSION } from "@/src/features/supplier-returns/constants/supplierReturns";

/** Tope de `recepciones_pendientes` en el backend (`recepciones_qs[:50]`). */
const BACKEND_PENDING_LIMIT = 50;

/**
 * Calidad (`/wms/quality-inspections`, EC-995).
 *
 * - "Por inspeccionar" es el onboarding, en memoria.
 * - "Inspeccionadas" está en MODO SERVIDOR y solo se monta (y se consulta) con
 *   su pestaña abierta. Su estado y la pestaña activa (`?tab=`) van en la URL:
 *   por eso la página envuelve la vista en `<Suspense>`.
 * - El contador de "Inspeccionadas" sale de `resumen/` sin filtros.
 */
export function QualityInspectionView() {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const tab = parseQualityTab(searchParams.get(QUALITY_TAB_PARAM));
  const onboarding = useQualityInspectionOnboarding();
  const resumen = useQualityInspectionsResumen();

  // La recepción que se inspecciona (el diálogo de "Por inspeccionar").
  const [selected, setSelected] = useState<QualityPendingReception | null>(null);
  // La inspección sin respuesta vive aquí y no en el diálogo (ni en la pestaña),
  // que se desmontan: cerrar, cambiar de pestaña y volver no la borran, como la
  // recepción (EC-1098). El formulario montado se registra en `retryTargetRef`.
  const retryTargetRef = useRef<QualityRetryTarget | null>(null);
  const pendingCreate = useQualityInspectionPendingCreate({ retryTargetRef });

  // Conserva el estado de la tabla. Compara contra el valor CRUDO de la URL: un
  // `?tab=` inválido se lee como "Por inspeccionar", y elegirla lo quita.
  const setTab = (next: QualityTab) => {
    const query = new URLSearchParams(window.location.search);
    const raw = query.get(QUALITY_TAB_PARAM);
    if (next === QUALITY_DEFAULT_TAB ? raw === null : raw === next) return;
    if (next === QUALITY_DEFAULT_TAB) query.delete(QUALITY_TAB_PARAM);
    else query.set(QUALITY_TAB_PARAM, next);
    const search = query.toString();
    window.history.replaceState(null, "", search ? `${pathname}?${search}` : pathname);
    // Al abrir el historial se releen juntos el contador, la lista y las
    // opciones: con solo uno al día, no coincidirían.
    if (next === "inspeccionadas") {
      void queryClient.invalidateQueries({ queryKey: QUALITY_INSPECTIONS_KEY });
    }
  };

  return (
    <div className="h-full flex flex-col min-h-0 gap-2">
      <ListTabs
        ariaLabel="Recepciones de calidad"
        value={tab}
        onChange={setTab}
        tabs={[
          {
            key: "pendientes",
            label: "Por inspeccionar",
            count: onboarding.data?.recepciones_pendientes.length ?? 0,
            countState: onboarding.hasLoaded ? "ready" : onboarding.isInitialError ? "unavailable" : "loading",
          },
          {
            key: "inspeccionadas",
            label: "Inspeccionadas",
            count: resumen.data?.inspeccionadas ?? 0,
            countState: resumen.hasLoaded ? "ready" : resumen.isInitialError ? "unavailable" : "loading",
          },
        ]}
      />
      <QualityFilterMemoryProvider>
        {tab === "pendientes" ? (
          <PendingTab
            selected={selected}
            onSelect={setSelected}
            pendingCreate={pendingCreate}
            retryTargetRef={retryTargetRef}
          />
        ) : (
          <DoneTab />
        )}
      </QualityFilterMemoryProvider>
    </div>
  );
}

/** "Por inspeccionar": las recepciones En calidad del onboarding. */
function PendingTab({
  selected,
  onSelect: setSelected,
  pendingCreate,
  retryTargetRef,
}: {
  selected: QualityPendingReception | null;
  onSelect: (reception: QualityPendingReception | null) => void;
  pendingCreate: QualityInspectionPendingCreate;
  retryTargetRef: { current: QualityRetryTarget | null };
}) {
  const queryClient = useQueryClient();
  const { data, isLoading, isInitialError, error, refetch, isFetching } = useQualityInspectionOnboarding();
  const recepciones = data?.recepciones_pendientes ?? [];

  // Ver Calidad exige `R-WMS-RECEPCIONES` (regla de ruta y backend, EC-990).
  // Registrar la inspección (liberar calidad) exige `C-WMS-RECEPCIONES`: es lo
  // que mete la mercancía al inventario (403 sin él).
  const { data: session } = useSession();
  const canSubmit = hasPermission("C-WMS-RECEPCIONES", session?.user);

  // El diálogo va aquí, no en la celda: la fila sale de la lista al registrar.
  // La selección vive en la vista, con la inspección pendiente.

  const rows: QualityPendingRow[] = recepciones.map((r) => {
    const pedidos = qualityPedidos(r);
    return {
      reception: r,
      id: r.id,
      folio: r.folio,
      pedidos,
      pedido: pedidos.map((p) => p.folio ?? "").join(" "),
      tipo_origen: r.tipo_origen,
      proveedor_nombre: r.proveedor_nombre ?? "",
      origen: r.origen_folio ?? "",
      almacen: r.almacen_nombre,
      fecha_recepcion: r.fecha_recepcion,
      piezas: r.detalle.reduce((acc, d) => acc + (Number(d.cantidad_recibida) || 0), 0),
      renglones: r.detalle.length,
    };
  });

  // Filtros estilo Excel en cada encabezado (en memoria: la lista llega completa).
  const columns = withHeaderFilters(getQualityPendingColumns({ onInspect: setSelected }), rows, {
    // La celda muestra el día local (`formatLocalDate`): el filtro, también.
    folio: { type: "month", get: (r) => localMonthFilterValue(r.fecha_recepcion), filterLabel: "mes de recepción" },
    pedido: { type: "distinct", get: (r) => r.pedidos[0]?.folio, searchable: true, emptyOption: "Sin pedido" },
    origen: {
      type: "distinct",
      get: (r) => r.tipo_origen,
      label: (r) => QUALITY_TIPO_LABEL[r.tipo_origen] ?? r.tipo_origen,
      filterLabel: "tipo de origen",
    },
    proveedor_nombre: { type: "distinct", get: (r) => r.proveedor_nombre, searchable: true, emptyOption: "Interno" },
  });

  // Excel/PDF: EXACTAMENTE las filas que deja ver la tabla (filtros de
  // encabezado, búsqueda y orden).
  const tableRef = useRef<DataTableHandle<QualityPendingRow>>(null);
  const { exportCsv, exportPdf } = useListExport({
    getRows: () => tableRef.current?.getFilteredRows() ?? [],
    columns: QUALITY_PENDING_EXPORT_COLUMNS,
    title: "Calidad · Por inspeccionar",
    fileName: "calidad-por-inspeccionar",
    summary: (exported) => `${exported.length} recepci${exported.length === 1 ? "ón" : "ones"}`,
  });

  // También el contador de "Inspeccionadas", que pudo fallar con la lista.
  const refetchAll = () =>
    Promise.all([refetch(), queryClient.invalidateQueries({ queryKey: QUALITY_INSPECTIONS_RESUMEN_KEY })]);

  return (
    <>
      {/* También sobre la tabla (a diferencia de la recepción): el diálogo de
          Calidad se cierra solo y, si la inspección sí se registró, su fila
          sale de la bandeja. Desde aquí el reintento no cierra nada. */}
      {pendingCreate.isBlocked && (
        <PendingCreateNotice
          id={QUALITY_PENDING_LIST_NOTE_ID}
          documento="inspección"
          isRetrying={pendingCreate.isRetrying}
          lastAttempt={pendingCreate.lastAttempt}
          hint={pendingCreate.hint}
          summary={pendingCreate.pendingMeta ? `recepción ${pendingCreate.pendingMeta.folio}` : null}
          onRetry={() => void pendingCreate.retry()}
        />
      )}
      {recepciones.length >= BACKEND_PENDING_LIMIT && (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          Se muestran las {BACKEND_PENDING_LIMIT} recepciones más recientes en espera de calidad;
          las anteriores aparecerán conforme se inspeccionen estas.
        </p>
      )}
      <DataTable
        ref={tableRef}
        columns={columns}
        data={rows}
        getRowId={(row) => String(row.id)}
        searchPlaceholder="Buscar pedido, recepción, OC, OP..."
        fillHeight
        onRefetch={refetchAll}
        isRefetching={isFetching}
        isLoading={isLoading}
        isError={isInitialError}
        errorTitle="Error al cargar las recepciones en espera de calidad"
        errorMessage={extractErrorMessage(error, "No se pudo cargar la información.")}
        onErrorRetry={refetchAll}
        loadingAriaLabel="Cargando recepciones en espera de calidad"
        emptyMessage="No hay recepciones en espera de calidad."
        actionButton={
          <div className="flex items-center gap-2 shrink-0">
            <ListExportButtons
              subject="recepciones por inspeccionar"
              onExcel={() => void exportCsv()}
              onPdf={() => void exportPdf()}
            />
          </div>
        }
      />
      <QualityInspectionDialog
        reception={selected}
        inspectores={data?.inspectores ?? []}
        canSubmit={canSubmit}
        onClose={() => setSelected(null)}
        pendingCreate={pendingCreate}
        retryTargetRef={retryTargetRef}
      />
    </>
  );
}

/** "Inspeccionadas": el historial en modo servidor. */
function DoneTab() {
  const queryClient = useQueryClient();
  const table = useQualityInspectionsTable();
  const [viewing, setViewing] = useState<QualityInspection | null>(null);
  const columns = getQualityDoneColumns({ onOpen: setViewing });

  const { data: session } = useSession();
  // Revertir calidad (EC-947): solo admin de empresa o superusuario, que es
  // exactamente lo que `role === "admin"` resume (`getSessionRole`).
  const isAdmin = session?.user?.role === "admin";
  // Devolver a proveedor (EC-951): el backend exige `C-WMS-RECEPCIONES`.
  const canCreateReturn = hasPermission(SUPPLIER_RETURN_WRITE_PERMISSION, session?.user);

  // "Revertir" sale de la fila actual, no de la copia del diálogo: si el backend
  // lo rechaza, la lista releída lo quita. También si la fila ya no está en la
  // página (p. ej. con un filtro por resultado).
  const currentRow = table.rows.find((row) => row.id === viewing?.id);

  // Excel/PDF: TODO lo que cumple los filtros, la búsqueda y el orden vigentes,
  // no solo la página visible.
  const { exportCsv, exportPdf } = useListExport({
    getRows: async () => (await fetchAllInspectionsInView()).map(toQualityDoneRow),
    columns: QUALITY_DONE_EXPORT_COLUMNS,
    title: "Calidad · Inspeccionadas",
    fileName: "calidad-inspeccionadas",
    summary: (exported) => `${exported.length} inspecci${exported.length === 1 ? "ón" : "ones"}`,
  });

  // La lista, las opciones de los filtros y el contador.
  const refetchAll = () => queryClient.invalidateQueries({ queryKey: QUALITY_INSPECTIONS_KEY });

  return (
    <>
      <DataTable
        columns={columns}
        {...table.tableProps}
        data={table.rows.map(toQualityDoneRow)}
        onRefetch={refetchAll}
        onErrorRetry={() => {
          // Con la página fuera de rango vuelve a la primera en vez de reintentar.
          table.tableProps.onErrorRetry();
          void queryClient.invalidateQueries({ queryKey: QUALITY_INSPECTIONS_FILTROS_KEY });
          void queryClient.invalidateQueries({ queryKey: QUALITY_INSPECTIONS_RESUMEN_KEY });
        }}
        getRowId={(row) => String(row.id)}
        searchPlaceholder="Pedido, folio, OC, OP, inspector…"
        fillHeight
        errorTitle="Error al cargar las inspecciones"
        loadingAriaLabel="Cargando inspecciones"
        emptyMessage="Aún no hay inspecciones registradas."
        actionButton={
          <div className="flex items-center gap-2 shrink-0">
            <ListExportButtons
              subject="inspecciones"
              onExcel={() => void exportCsv()}
              onPdf={() => void exportPdf()}
            />
          </div>
        }
      />
      <QualityInspectionResultDialog
        inspection={viewing}
        isAdmin={isAdmin}
        canRevert={isAdmin && isQualityInspectionRevertible(currentRow)}
        canCreateReturn={canCreateReturn}
        onClose={() => setViewing(null)}
      />
    </>
  );
}
