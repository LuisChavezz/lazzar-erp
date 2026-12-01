"use client";

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import { DataTable, type DataTableHandle } from "@/src/components/DataTable";
import { DocumentListFilters } from "@/src/components/DocumentListFilters";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { Button } from "@/src/components/Button";
import { MainDialog } from "@/src/components/MainDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { ReceiptIcon } from "@/src/components/Icons";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import { DIALOG_WIDTH_SECTIONED_FORM } from "@/src/constants/dialogWidths";
import { FINANCE_CANCEL_PERMISSION } from "@/src/constants/financePermissions";
import { useDialogRecord } from "@/src/hooks/useDialogRecord";
import { useListExport } from "@/src/hooks/useListExport";
import { useUrlFilters } from "@/src/hooks/useUrlFilters";
import { buildDistinctFilterOptions } from "@/src/utils/columnFilterOptions";
import { getFinanceCancelState, getFinanceWriteState, guardFinanceWrite } from "@/src/utils/financeWrite";
import { listErrorMessage } from "@/src/utils/listErrorMessage";
import { urlFiltersMatch } from "@/src/utils/urlFiltersMatch";
import { CancelReasonDialogFor } from "@/src/features/document-cancellation/components/CancelReasonDialog";
import { PAYMENTS_TABLE } from "../constants/paymentsTable";
import type { Pago } from "../interfaces/payment.interface";
import { pagoDetailOptions } from "../hooks/pagoDetailOptions";
import { refreshPagoLists } from "../hooks/refreshPagoLists";
import { usePagos } from "../hooks/usePagos";
import {
  PaymentRowActionsProvider,
  usePendingPaymentIds,
} from "../hooks/usePaymentRowActions";
import { pagoCancelDialogContent } from "../utils/pagoCancelAction";
import { PAYMENT_EXPORT_COLUMNS } from "../utils/pagoExport";
import { getPagoLabel, getProveedorLabel } from "../utils/pagoLabels";
import { getColumns, PAYMENT_HEADER_FILTERS } from "./PaymentColumns";
import { PaymentDetailDialog } from "./PaymentDetailDialog";
import PaymentForm from "./PaymentForm";

const ROWS_LOADING = "Espera a que termine de cargar el filtro.";
const OPTIONS_ERROR = "No se pudieron cargar las opciones. Usa «Actualizar datos».";

/**
 * Listado de pagos a proveedor, con el formato de Facturación (`InvoiceList`).
 * Fechas de pago y proveedor filtran en el SERVIDOR y viven en la URL
 * (`PAYMENTS_TABLE`; la página envuelve la lista en `<Suspense>`). La búsqueda,
 * el orden, la página y los filtros de encabezado (estatus, sucursal, cuenta y
 * método) son de la tabla, en memoria: el endpoint no pagina.
 */
export default function PaymentList() {
  // Registrar y cancelar pagos exige `FINANCE_WRITE_PERMISSION` (EC-733). Sin él,
  // "+ Nuevo pago" se oculta y "Cancelar pago" se muestra deshabilitado con su
  // motivo (`FINANCE_WRITE_PERMISSION_REASON`).
  const { data: session, status: sessionStatus } = useSession();
  const { canWrite } = getFinanceWriteState(session?.user, sessionStatus);
  // Cancelar pide además `CANCELAR-FIN-PAGOS` (nucleo-erp#1356, EC-950).
  const cancel = getFinanceCancelState(session?.user, sessionStatus, FINANCE_CANCEL_PERMISSION.pagos);
  const queryClient = useQueryClient();

  const { filters, setFilter, hasActiveFilters, clearFilters } = useUrlFilters(PAYMENTS_TABLE);
  const {
    pagos,
    dataUpdatedAt,
    hasLoaded,
    isLoading,
    isFetching,
    isPlaceholderData,
    isInitialError,
    error,
    refetch,
  } = usePagos(filters);
  // El listado COMPLETO (sin filtros, la misma consulta de arriba). De él salen
  // las opciones de los filtros, que así no se reducen al filtrar.
  const {
    pagos: allPagos,
    isLoading: isLoadingOptions,
    isFetching: isFetchingAll,
    isInitialError: isErrorOptions,
    refetch: refetchAll,
  } = usePagos();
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

  // Cancelaciones en vuelo POR PAGO, leídas de la MutationCache: deshabilitan
  // "Cancelar pago" en su fila. El candado contra el doble envío es la mutación
  // por pago de `CancelReasonDialog`.
  const busyIds = usePendingPaymentIds();

  const [isFormOpen, setIsFormOpen] = useState(false);
  // Candado del envío del alta (ver `usePaymentForm`): se toma al enviar y se lee
  // en el `onOpenChange` del diálogo, así que no se cierra (X, Cerrar, Esc) a
  // media petición: se podría reabrir y registrar el mismo pago dos veces.
  const formSubmitLockRef = useRef(false);
  // Estado de AMBOS diálogos en la vista, no en la celda de acciones: una celda
  // se desmonta al ordenar, filtrar o paginar, y cancelar cambia el `estatus`,
  // que es justo uno de los filtros.
  const [openDetailId, setOpenDetailId] = useState<number | null>(null);
  const [cancelTargetId, setCancelTargetId] = useState<number | null>(null);

  // El pago del diálogo abierto. Su estado sale de `["pago-detail", id]`; la fila
  // solo lo abre al instante.
  const dialogId = openDetailId ?? cancelTargetId;
  const { record: dialogPago, isGone } = useDialogRecord(dialogId, {
    options: pagoDetailOptions(dialogId),
    row: pagos.find((pago) => pago.id === dialogId),
    rowUpdatedAt: dataUpdatedAt,
    toastId: "pago-dialog-refetch-error",
  });

  // Los diálogos solo se cierran solos si el servidor confirma que el pago ya no
  // existe: un `404` de su lectura. Que las listas no lo traigan no lo dice, y
  // uno que cambió de estatus por fuera lo detiene el `400` de `cancelar/`. Se
  // ajusta en RENDER (estado derivado) y no en un efecto, que dispararía
  // `react-hooks/set-state-in-effect`.
  const [gonePago, setGonePago] = useState<{ label: string } | null>(null);
  if (isGone && dialogId !== null) {
    setGonePago({ label: getPagoLabel({ id: dialogId }) });
    setOpenDetailId(null);
    setCancelTargetId(null);
  }
  // Se dice por qué se cerró, y la fila sale de las listas.
  useEffect(() => {
    if (!gonePago) return;
    toast.error(`El pago ${gonePago.label} ya no existe o no tienes acceso a él.`, {
      id: "pago-gone",
    });
    void refreshPagoLists(queryClient);
  }, [gonePago, queryClient]);

  // El menú ya lo muestra deshabilitado sin el permiso; se repite aquí por si la
  // sesión cambió entre pintarlo y seleccionar.
  const handleCancel = (id: number) => {
    if (!guardFinanceWrite(cancel, cancel.reason)) return;
    setCancelTargetId(id);
  };

  /**
   * Una acción del menú de FILA, que no procede mientras se ven las filas del
   * filtro anterior. `rowsInert` no basta: un menú ya abierto vive en un portal.
   */
  const fromRow = (action: (id: number) => void) => (id: number) => {
    if (isPlaceholderData) toast.error(ROWS_LOADING, { id: "pago-rows-loading" });
    else action(id);
  };

  // Columnas estáticas: callbacks y "en vuelo" van por `PaymentRowActionsProvider`.
  // Las opciones de los filtros de encabezado se arman con el listado completo.
  const columns = withHeaderFilters(getColumns(), allPagos, PAYMENT_HEADER_FILTERS);

  // Excel/PDF: EXACTAMENTE las filas que deja ver la tabla (filtros, búsqueda y
  // orden), y solo si son las del filtro vigente. `hasLoaded` es `false` en la
  // carga, en el error y mientras se ven las filas del filtro anterior; la URL
  // se revisa aparte porque cambia un instante antes que este render.
  const tableRef = useRef<DataTableHandle<Pago>>(null);
  const { exportCsv, exportPdf } = useListExport({
    getRows: () => {
      if (!hasLoaded || !urlFiltersMatch(PAYMENTS_TABLE, filters, window.location.search)) {
        throw new Error("Los pagos aún se están actualizando. Intenta de nuevo.");
      }
      return tableRef.current?.getFilteredRows() ?? [];
    },
    columns: PAYMENT_EXPORT_COLUMNS,
    title: "Pagos a proveedor",
    brand: "ERP LAZZAR · Finanzas",
    fileName: "pagos",
    summary: (rows) => `${rows.length} pago${rows.length === 1 ? "" : "s"}`,
  });

  // `DataTable` se monta SIEMPRE: recibe `isLoading`/`isError` y alterna solo su
  // cuerpo, de modo que el toolbar —búsqueda, refrescar, columnas y el botón
  // "+ Nuevo pago"— sigue disponible durante la carga, ante un error y mientras
  // carga un filtro nuevo. En este último caso solo se bloquean las FILAS
  // (`rowsInert`), que son las del filtro anterior, y la exportación.
  return (
    <PaymentRowActionsProvider
      value={{
        onViewDetail: fromRow(setOpenDetailId),
        onCancel: fromRow(handleCancel),
        busyIds,
        cancel,
      }}
    >
      <div className="flex flex-col space-y-3">
        <DocumentListFilters
          dates={{
            from: filters.fecha_inicio,
            to: filters.fecha_fin,
            onFromChange: (value) => setFilter("fecha_inicio", value),
            onToChange: (value) => setFilter("fecha_fin", value),
            fromLabel: "Pagados desde",
          }}
          tercero={{
            name: "proveedor",
            label: "Proveedor",
            allLabel: "Todos los proveedores",
            value: filters.proveedor,
            options: buildDistinctFilterOptions(allPagos, (r) => r.proveedor, getProveedorLabel),
            isLoading: isLoadingOptions,
            optionsError: isErrorOptions ? OPTIONS_ERROR : undefined,
            fallbackLabel: (id) => `Proveedor #${id}`,
            onChange: (id) => setFilter("proveedor", id),
          }}
          hasActiveFilters={hasActiveFilters}
          onClear={clearFilters}
        />
        {/* Alto FIJO: la página hace scroll. */}
        <div className="h-[44rem] flex flex-col">
          <DataTable
            ref={tableRef}
            columns={columns}
            data={pagos}
            // Las del filtro anterior ya no se actualizan: no se actúa sobre ellas.
            rowsInert={isPlaceholderData}
            // Un filtro nuevo vuelve a la página 1. También un alta: sin el
            // número de filas, quien esté en la página 2 no vería su pago.
            paginationResetKey={JSON.stringify([filters, pagos.length])}
            emptyMessage={
              hasActiveFilters ? "No hay pagos con estos filtros." : "No hay pagos registrados."
            }
            searchPlaceholder="Buscar pago, factura, proveedor..."
            fillHeight
            onRefetch={refresh}
            // La primera carga de un filtro ya la indican las filas atenuadas: no
            // desactiva "Actualizar datos".
            isRefetching={(isFetching && !isPlaceholderData) || isFetchingAll}
            isLoading={isLoading}
            isError={isInitialError}
            errorTitle="Error al cargar los pagos"
            errorMessage={listErrorMessage(error, "No se pudo cargar la información.")}
            onErrorRetry={retry}
            loadingAriaLabel="Cargando pagos"
            getRowId={(row) => String(row.id)}
            actionButton={
              <div className="flex items-center gap-2 shrink-0">
                <ListExportButtons
                  subject="pagos"
                  disabled={!hasLoaded}
                  onExcel={() => void exportCsv()}
                  onPdf={() => void exportPdf()}
                />
                {/* Sin permiso de escritura no hay alta: el botón se oculta. */}
                {canWrite && (
                  <MainDialog
                    title={
                      <DialogHeader
                        title="Registrar Pago"
                        subtitle="Aplicación contra cuentas por pagar"
                        statusColor="emerald"
                        icon={ReceiptIcon}
                      />
                    }
                    open={isFormOpen}
                    onOpenChange={(open) => {
                      if (!open && formSubmitLockRef.current) return;
                      setIsFormOpen(open);
                    }}
                    maxWidth={DIALOG_WIDTH_SECTIONED_FORM}
                    trigger={
                      <Button
                        variant="primary"
                        rounded="full"
                        className="hover:scale-105 active:scale-95"
                      >
                        + Nuevo pago
                      </Button>
                    }
                  >
                    {/* Se monta solo mientras el diálogo está abierto: así los catálogos
                        del formulario se piden bajo demanda y cada alta arranca limpia. */}
                    {isFormOpen && (
                      <PaymentForm
                        onSuccess={() => setIsFormOpen(false)}
                        submitLockRef={formSubmitLockRef}
                      />
                    )}
                  </MainDialog>
                )}
              </div>
            }
          />
        </div>

        {openDetailId !== null && dialogPago && (
          <PaymentDetailDialog
            pago={dialogPago}
            open={true}
            onOpenChange={(open) => {
              if (!open) setOpenDetailId(null);
            }}
          />
        )}

        {/* Cancelar con el motivo obligatorio (EC-950); el candado por pago es la
            mutación del diálogo. */}
        <CancelReasonDialogFor
          target={cancelTargetId}
          content={pagoCancelDialogContent}
          open={cancelTargetId !== null}
          onOpenChange={(open) => {
            if (!open) setCancelTargetId(null);
          }}
        />
      </div>
    </PaymentRowActionsProvider>
  );
}
