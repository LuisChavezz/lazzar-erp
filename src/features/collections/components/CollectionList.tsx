"use client";

import { useEffect, useRef, useState } from "react";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import { DataTable, type DataTableHandle } from "@/src/components/DataTable";
import { DocumentListFilters } from "@/src/components/DocumentListFilters";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { Button } from "@/src/components/Button";
import { MainDialog } from "@/src/components/MainDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { ReceiptIcon } from "@/src/components/Icons";
import { DIALOG_WIDTH_SECTIONED_FORM } from "@/src/constants/dialogWidths";
import { useDialogRecord } from "@/src/hooks/useDialogRecord";
import { useListExport } from "@/src/hooks/useListExport";
import { useUrlFilters } from "@/src/hooks/useUrlFilters";
import { buildDistinctFilterOptions } from "@/src/utils/columnFilterOptions";
import { listErrorMessage } from "@/src/utils/listErrorMessage";
import { hasPermission } from "@/src/utils/permissions";
import { urlFiltersMatch } from "@/src/utils/urlFiltersMatch";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import { getCollectionColumns, getCollectionHeaderFilters } from "./CollectionColumns";
import { CollectionDetailDialog } from "./CollectionDetailDialog";
import { CreateCobroForm } from "./CreateCobroForm";
import { CobroRepStampDialog } from "./CobroRepStampDialog";
import { CobroRepCancelDialog } from "./CobroRepCancelDialog";
import { FINANCE_WRITE_PERMISSION } from "@/src/constants/financePermissions";
import { COLLECTIONS_TABLE } from "../constants/collectionsTable";
import {
  COBRO_DIALOG_TOAST_ID,
  cobroDetailKey,
  cobroDetailOptions,
} from "../hooks/cobroDetailOptions";
import { refreshCobroLists } from "../hooks/cobroQueryCache";
import { useCobroWritePending } from "../hooks/useCobroWritePending";
import { CollectionRowActionsProvider } from "../hooks/useCollectionRowActions";
import { canStampCobroRep } from "../utils/cobroRepStamping";
import { canOfferCobroCancel } from "../utils/cobroCancellation";
import { canCancelCobroRep } from "../utils/cobroRepCancellation";
import { CollectionCancelDialog } from "./CollectionCancelDialog";
import { CobroDraftEditDialog } from "./CobroDraftEditDialog";
import { CobroDraftApplyDialog } from "./CobroDraftApplyDialog";
import { CobroDraftDeleteDialog } from "./CobroDraftDeleteDialog";
import { canManageCobroDraft, isDeletableCobroDraft } from "../utils/cobroDraft";
import { useCobros } from "../hooks/useCobros";
import { COLLECTION_EXPORT_COLUMNS } from "../utils/cobroExport";
import { getClienteLabel } from "../utils/cobroLabels";
import type { Cobro } from "../interfaces/collection.interface";
import { cobroLabel, toCobroRow } from "../utils/collection.utils";

/** Confirmaciones y formularios sobre UN cobro; a lo más uno abierto. */
type CobroActionType = "stamp-rep" | "cancel-rep" | "cancel" | "edit" | "apply" | "delete";

const ROWS_LOADING = "Espera a que termine de cargar el filtro.";
const OPTIONS_ERROR = "No se pudieron cargar las opciones. Usa «Actualizar datos».";

/**
 * Listado de cobros, con el formato de Facturación (`InvoiceList`). Fechas de
 * cobro y cliente filtran en el SERVIDOR y viven en la URL (`COLLECTIONS_TABLE`;
 * la página envuelve la lista en `<Suspense>`). La búsqueda, el orden, la página
 * y los filtros de encabezado (estatus, REP, sucursal, cuenta y método) son de la
 * tabla, en memoria: el endpoint no pagina. Los indicadores (`CollectionStats`)
 * no cambian con los filtros.
 */
export function CollectionList() {
  const queryClient = useQueryClient();
  const { filters, setFilter, hasActiveFilters, clearFilters } = useUrlFilters(COLLECTIONS_TABLE);
  const {
    cobros,
    dataUpdatedAt,
    hasLoaded,
    isLoading,
    isFetching,
    isPlaceholderData,
    isInitialError,
    error,
    refetch,
  } = useCobros(filters);
  // El listado COMPLETO (sin filtros, la misma consulta de arriba). De él salen
  // las opciones de los filtros, que así no se reducen al filtrar.
  const {
    cobros: allCobros,
    isLoading: isLoadingOptions,
    isFetching: isFetchingAll,
    isInitialError: isErrorOptions,
    refetch: refetchAll,
  } = useCobros();
  // Sin filtros, la lista completa es la misma consulta: basta con `refetch`.
  // Con filtros, "Actualizar datos" también la relee (de ella salen las opciones
  // y lo que se ve al limpiar los filtros). "Reintentar" solo si nunca cargó.
  const refresh = () => {
    void refetch();
    if (hasActiveFilters) void refetchAll();
  };
  const retry = () => {
    void refetch();
    if (isErrorOptions && hasActiveFilters) void refetchAll();
  };

  // Ver la lista exige `R-CONTABILIDAD-CXC` o `R-CONTABILIDAD` (lo aplica `proxy.ts`); registrar un
  // cobro exige además el permiso que valida el backend. `hasPermission` deja
  // pasar a `role === "admin"`.
  const { data: session } = useSession();
  const canCreate = hasPermission(FINANCE_WRITE_PERMISSION, session?.user);
  const [isFormOpen, setIsFormOpen] = useState(false);
  // Candado del alta (ver `useCreateCobroForm`): se toma al enviar, ANTES de la
  // validación, así que el diálogo no se cierra (Cerrar, X, Esc) desde el primer
  // frame; cerrarlo a medias escondería su resultado. Se lee en el handler.
  const createSubmitLockRef = useRef(false);

  // Estado de los diálogos en la VISTA, no en la celda: una celda se desmonta al
  // ordenar, filtrar o paginar, y el estatus del cobro (uno de los filtros)
  // cambia con sus acciones. La acción se abre desde el detalle, que queda
  // debajo; "Timbrar REP", también desde el menú de la fila.
  const [openDetailId, setOpenDetailId] = useState<number | null>(null);
  const [action, setAction] = useState<{ type: CobroActionType; id: number } | null>(null);

  // El cobro del diálogo abierto. Su estado sale de su detalle
  // (`cobroDetailOptions`); la fila solo lo abre al instante. Va el `Cobro` tal
  // cual, y lo derivado se calcula después (ver `toCobroRow`).
  const dialogId = openDetailId ?? action?.id ?? null;
  const { record, isGone } = useDialogRecord(dialogId, {
    options: cobroDetailOptions(dialogId),
    row: cobros.find((cobro) => cobro.id === dialogId),
    rowUpdatedAt: dataUpdatedAt,
    toastId: COBRO_DIALOG_TOAST_ID,
  });
  const dialogCobro = record ? toCobroRow(record) : null;
  const detailCobro = openDetailId !== null ? dialogCobro : null;

  /** Cierra todos los diálogos de un cobro que ya no existe. */
  const closeDialogsOf = (id: number) => {
    setOpenDetailId((current) => (current === id ? null : current));
    setAction((current) => (current?.id === id ? null : current));
  };

  // Los diálogos solo se cierran solos con un `404` de la lectura de esta
  // apertura o al eliminar el borrador (`onDeleted`); que las listas no traigan
  // el cobro no dice que ya no exista. Con una escritura en curso, el `404`
  // espera: cerrar perdería el formulario o escondería su resultado. Al terminar
  // se relee, y decide esa lectura. Se ajusta en RENDER (estado derivado) y no en
  // un efecto, que dispararía `react-hooks/set-state-in-effect`.
  const isWriting = useCobroWritePending(dialogId);
  const isRereading = useIsFetching({ queryKey: cobroDetailKey(dialogId), exact: true }) > 0;
  const [goneCobro, setGoneCobro] = useState<{ label: string } | null>(null);
  if (isGone && !isWriting && !isRereading && dialogId !== null) {
    setGoneCobro({ label: cobroLabel(record ?? { id: dialogId, folio: null }) });
    closeDialogsOf(dialogId);
  }
  // Se dice por qué se cerró, y la fila sale de las listas.
  useEffect(() => {
    if (!goneCobro) return;
    toast.error(`El cobro ${goneCobro.label} ya no existe o no tienes acceso a él.`, {
      id: "cobro-gone",
    });
    void refreshCobroLists(queryClient);
  }, [goneCobro, queryClient]);

  /** Props comunes del diálogo de una acción; cada uno toma su copia al abrir. */
  const actionDialogProps = (type: CobroActionType) => {
    const open = action?.type === type;
    return {
      cobro: open ? dialogCobro : null,
      open,
      onOpenChange: (next: boolean) => {
        if (!next) setAction((current) => (current?.type === type ? null : current));
      },
    };
  };

  // Columnas estáticas; las opciones de los filtros de encabezado se arman con el
  // listado completo.
  const columns = withHeaderFilters(
    getCollectionColumns(),
    allCobros,
    getCollectionHeaderFilters(),
  );

  /**
   * Una acción del menú de FILA, que no procede mientras se ven las filas del
   * filtro anterior. `rowsInert` no basta: un menú ya abierto vive en un portal.
   */
  const fromRow = (run: (id: number) => void) => (id: number) => {
    if (isPlaceholderData) toast.error(ROWS_LOADING, { id: "cobro-rows-loading" });
    else run(id);
  };

  // Callbacks y "Timbrar REP" (que depende de la sesión) van por contexto para
  // que las columnas no cambien (y las celdas no se remonten) cuando la sesión
  // se resuelve.
  const rowActions = {
    onViewDetail: fromRow(setOpenDetailId),
    canStampRep: (cobro: Cobro) => canStampCobroRep(cobro, session?.user),
    onStampRep: fromRow((id) => setAction({ type: "stamp-rep", id })),
  };

  // Excel/PDF: EXACTAMENTE las filas que deja ver la tabla (filtros, búsqueda y
  // orden), y solo si son las del filtro vigente. `hasLoaded` es `false` en la
  // carga, en el error y mientras se ven las filas del filtro anterior; la URL
  // se revisa aparte porque cambia un instante antes que este render.
  const tableRef = useRef<DataTableHandle<Cobro>>(null);
  const { exportCsv, exportPdf } = useListExport({
    getRows: () => {
      if (!hasLoaded || !urlFiltersMatch(COLLECTIONS_TABLE, filters, window.location.search)) {
        throw new Error("Los cobros aún se están actualizando. Intenta de nuevo.");
      }
      return tableRef.current?.getFilteredRows() ?? [];
    },
    columns: COLLECTION_EXPORT_COLUMNS,
    title: "Cobros",
    brand: "ERP LAZZAR · Finanzas",
    fileName: "cobros",
    summary: (rowsToExport) =>
      `${rowsToExport.length} cobro${rowsToExport.length === 1 ? "" : "s"}`,
  });

  const openAction = (type: CobroActionType) => {
    if (openDetailId !== null) setAction({ type, id: openDetailId });
  };

  // Acciones de borrador del detalle: un borrador sin folio se ELIMINA (no deja
  // hueco en la serie); con folio, o aplicado, se cancela.
  const canManageDraft = detailCobro !== null && canManageCobroDraft(detailCobro, session?.user);
  const isDeletableDraft = detailCobro !== null && isDeletableCobroDraft(detailCobro);

  // `DataTable` se monta SIEMPRE: recibe `isLoading`/`isError` y alterna solo su
  // cuerpo, de modo que el toolbar (búsqueda, refrescar, columnas y el botón
  // "+ Nuevo cobro") sigue disponible durante la carga, ante un error y mientras
  // carga un filtro nuevo. En este último caso solo se bloquean las FILAS
  // (`rowsInert`), que son las del filtro anterior, y la exportación.
  return (
    <CollectionRowActionsProvider value={rowActions}>
      <div className="flex flex-col space-y-3">
        <DocumentListFilters
          dates={{
            from: filters.fecha_inicio,
            to: filters.fecha_fin,
            onFromChange: (value) => setFilter("fecha_inicio", value),
            onToChange: (value) => setFilter("fecha_fin", value),
            fromLabel: "Cobrados desde",
          }}
          tercero={{
            name: "cliente",
            label: "Cliente",
            allLabel: "Todos los clientes",
            value: filters.cliente,
            options: buildDistinctFilterOptions(allCobros, (r) => r.cliente, getClienteLabel),
            isLoading: isLoadingOptions,
            optionsError: isErrorOptions ? OPTIONS_ERROR : undefined,
            fallbackLabel: (id) => `Cliente #${id}`,
            onChange: (id) => setFilter("cliente", id),
          }}
          hasActiveFilters={hasActiveFilters}
          onClear={clearFilters}
        />
        {/* Alto FIJO: la página hace scroll. */}
        <div className="h-[44rem] flex flex-col">
          <DataTable
            ref={tableRef}
            columns={columns}
            // El arreglo de la consulta, SIN mapear: uno nuevo en cada render (p. ej.
            // al abrir un diálogo) haría que la tabla vuelva a la página 1.
            data={cobros}
            // Las del filtro anterior ya no se actualizan: no se actúa sobre ellas.
            rowsInert={isPlaceholderData}
            // Un filtro nuevo vuelve a la página 1. También un alta: sin el
            // número de filas, quien esté en la página 2 no vería su cobro.
            paginationResetKey={JSON.stringify([filters, cobros.length])}
            emptyMessage={
              hasActiveFilters ? "No hay cobros con estos filtros." : "No hay cobros registrados."
            }
            searchPlaceholder="Buscar cobro, factura, cliente..."
            fillHeight
            onRefetch={refresh}
            // La primera carga de un filtro ya la indican las filas atenuadas: no
            // desactiva "Actualizar datos".
            isRefetching={(isFetching && !isPlaceholderData) || isFetchingAll}
            isLoading={isLoading}
            isError={isInitialError}
            errorTitle="Error al cargar los cobros"
            errorMessage={listErrorMessage(error, "No se pudo cargar la información.")}
            onErrorRetry={retry}
            loadingAriaLabel="Cargando cobros"
            getRowId={(row) => String(row.id)}
            actionButton={
              <div className="flex items-center gap-2 shrink-0">
                <ListExportButtons
                  subject="cobros"
                  disabled={!hasLoaded}
                  onExcel={() => void exportCsv()}
                  onPdf={() => void exportPdf()}
                />
                {canCreate && (
                  <MainDialog
                    title={
                      <DialogHeader
                        title="Registrar Cobro"
                        subtitle="Aplicación contra cuentas por cobrar"
                        statusColor="emerald"
                        icon={ReceiptIcon}
                      />
                    }
                    open={isFormOpen}
                    onOpenChange={(open) => {
                      if (!open && createSubmitLockRef.current) return;
                      setIsFormOpen(open);
                    }}
                    maxWidth={DIALOG_WIDTH_SECTIONED_FORM}
                    trigger={
                      <Button
                        variant="primary"
                        rounded="full"
                        className="hover:scale-105 active:scale-95"
                      >
                        + Nuevo cobro
                      </Button>
                    }
                  >
                    {/* Montado solo con el diálogo abierto: los catálogos se piden bajo
                        demanda y cada alta arranca limpia. */}
                    {isFormOpen && (
                      <CreateCobroForm
                        onSuccess={() => setIsFormOpen(false)}
                        submitLockRef={createSubmitLockRef}
                      />
                    )}
                  </MainDialog>
                )}
              </div>
            }
          />
        </div>
      </div>

      {detailCobro && (
        <CollectionDetailDialog
          cobro={detailCobro}
          open={true}
          onOpenChange={(open) => {
            if (!open) setOpenDetailId(null);
          }}
          onStampRep={
            canStampCobroRep(detailCobro, session?.user) ? () => openAction("stamp-rep") : undefined
          }
          onCancelRep={
            canCancelCobroRep(detailCobro, session?.user) ? () => openAction("cancel-rep") : undefined
          }
          onCancel={
            canOfferCobroCancel(detailCobro, session?.user) && !isDeletableDraft
              ? () => openAction("cancel")
              : undefined
          }
          onEdit={canManageDraft ? () => openAction("edit") : undefined}
          onApply={canManageDraft ? () => openAction("apply") : undefined}
          onDelete={canManageDraft && isDeletableDraft ? () => openAction("delete") : undefined}
        />
      )}

      {/* Montados siempre: la copia de `useDialogSession` sobrevive a la
          animación de cierre y a que el cobro se relea o desaparezca. */}
      <CobroRepStampDialog {...actionDialogProps("stamp-rep")} />
      <CobroRepCancelDialog {...actionDialogProps("cancel-rep")} />
      <CobroDraftEditDialog {...actionDialogProps("edit")} />
      <CobroDraftApplyDialog {...actionDialogProps("apply")} />
      <CobroDraftDeleteDialog {...actionDialogProps("delete")} onDeleted={closeDialogsOf} />
      <CollectionCancelDialog {...actionDialogProps("cancel")} />
    </CollectionRowActionsProvider>
  );
}
