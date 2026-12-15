"use client";

import { useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { DataTable, type DataTableHandle } from "@/src/components/DataTable";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { useListExport } from "@/src/hooks/useListExport";
import { INVOICE_EXPORT_COLUMNS } from "../utils/invoiceExport";
import { useUrlFilters } from "@/src/hooks/useUrlFilters";
import { buildDistinctFilterOptions } from "@/src/utils/columnFilterOptions";
import { listErrorMessage } from "@/src/utils/listErrorMessage";
import { hasPermission } from "@/src/utils/permissions";
import { canSendInvoiceEmail } from "../utils/invoiceEmailPermission";
import { urlFiltersMatch } from "@/src/utils/urlFiltersMatch";
import { Button } from "@/src/components/Button";
import { DocumentListFilters } from "@/src/components/DocumentListFilters";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import { getClienteLabel, getInvoiceColumns, getInvoiceHeaderFilters } from "./InvoiceColumns";
import { CreateInvoiceDialog } from "./CreateInvoiceDialog";
import { InvoiceCancelDialog } from "./InvoiceCancelDialog";
import { CancelledInvoiceCfdiCancelDialog } from "./CancelledInvoiceCfdiCancelDialog";
import { InvoiceSendEmailConfirmDialog } from "./InvoiceSendEmailConfirmDialog";
import {
  canCancelCancelledInvoiceCfdi,
  canCancelInvoice,
} from "../utils/invoiceCancellation";
import { FINANCE_WRITE_PERMISSION } from "@/src/constants/financePermissions";
import { INVOICES_TABLE } from "../constants/invoicesTable";
import type { InvoiceListRow } from "../interfaces/invoice.interface";
import { useInvoices } from "../hooks/useInvoices";
import { useInvoicePendingCreate } from "../hooks/useCreateInvoiceFromOnboarding";
import {
  InvoiceRowActionsProvider,
  useInvoiceListDocumentActions,
} from "../hooks/useInvoiceListDocumentActions";

const OPTIONS_ERROR = "No se pudieron cargar las opciones. Usa «Actualizar datos».";

/**
 * Listado de facturas. Fechas de emisión, cliente y vendedor filtran en el
 * SERVIDOR y viven en la URL (`INVOICES_TABLE`; la página envuelve la lista en
 * `<Suspense>`). La búsqueda, el orden, la página y los filtros de encabezado
 * (estatus y CFDI) son de la tabla, en memoria: el endpoint no pagina.
 *
 * Sin las eliminadas (baja lógica): su página de detalle conserva el aviso.
 */
export const InvoiceList = () => {
  const { filters, setFilter, hasActiveFilters, clearFilters } = useUrlFilters(INVOICES_TABLE);
  const {
    invoices,
    hasLoaded,
    isLoading,
    isFetching,
    isPlaceholderData,
    isInitialError,
    error,
    refetch,
  } = useInvoices({ excludeDeleted: true, params: filters });
  // El listado COMPLETO: la misma consulta de los KPIs (y, sin filtros, la de
  // arriba). De él salen las opciones de los filtros, que así no se reducen al
  // filtrar.
  const {
    invoices: allInvoices,
    isLoading: isLoadingOptions,
    isFetching: isFetchingAll,
    isInitialError: isErrorOptions,
    refetch: refetchAll,
  } = useInvoices({ excludeDeleted: true });
  const optionsError = isErrorOptions ? OPTIONS_ERROR : undefined;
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

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  // El alta de factura PENDIENTE (EC-1082) vive aquí, fuera del diálogo: si se
  // queda sin respuesta, cerrar y volver a abrir no pierde su `Idempotency-Key`
  // ni su cuerpo. Si el reenvío la confirma, se cierra el asistente.
  const pendingCreate = useInvoicePendingCreate({ onDone: () => setIsCreateOpen(false) });

  // Ver el listado exige `R-CONTABILIDAD-FACTURACION` o `R-CONTABILIDAD` (ver `routePermissions`);
  // facturar es una escritura de Finanzas y exige `E-FIN-FACTURAS`
  // (`FINANCE_WRITE_PERMISSION`); sin él el botón se oculta. `hasPermission` ya
  // cortocircuita para el rol "admin".
  const { data: session } = useSession();
  const canCreate = hasPermission(FINANCE_WRITE_PERMISSION, session?.user);

  // Factura a cancelar. El diálogo vive aquí y no en la celda: al quedar
  // Cancelada, un filtro de estatus puede sacar la fila de la tabla.
  const [invoiceToCancel, setInvoiceToCancel] = useState<InvoiceListRow | null>(
    null,
  );
  // Factura Cancelada cuyo CFDI vigente se cancela ante el SAT (EC-764); mismo motivo.
  const [invoiceCfdiToCancel, setInvoiceCfdiToCancel] =
    useState<InvoiceListRow | null>(null);

  // Correo del menú de cada fila: una sola instancia, por contexto.
  const { emailDialog, ...documentActions } = useInvoiceListDocumentActions();
  const rowActions = {
    ...documentActions,
    canSendEmail: canSendInvoiceEmail(session?.user),
    canCancel: (invoice: InvoiceListRow) =>
      canCancelInvoice(invoice, session?.user),
    onCancel: setInvoiceToCancel,
    canCancelCfdi: (invoice: InvoiceListRow) =>
      canCancelCancelledInvoiceCfdi(invoice, session?.user),
    onCancelCfdi: setInvoiceCfdiToCancel,
  };

  // Excel/PDF: EXACTAMENTE las filas que deja ver la tabla (filtros, búsqueda y
  // orden), y solo si son las del filtro vigente. `hasLoaded` es `false` en la
  // carga, en el error y mientras se ven las filas del filtro anterior; la URL
  // se revisa aparte porque cambia un instante antes que este render.
  const tableRef = useRef<DataTableHandle<InvoiceListRow>>(null);
  const { exportCsv, exportPdf } = useListExport({
    getRows: () => {
      if (!hasLoaded || !urlFiltersMatch(INVOICES_TABLE, filters, window.location.search)) {
        throw new Error("Las facturas aún se están actualizando. Intenta de nuevo.");
      }
      return tableRef.current?.getFilteredRows() ?? [];
    },
    columns: INVOICE_EXPORT_COLUMNS,
    title: "Facturas",
    brand: "ERP LAZZAR · Finanzas",
    fileName: "facturas",
    summary: (rows) => `${rows.length} factura${rows.length === 1 ? "" : "s"}`,
  });

  // Las opciones de los filtros de encabezado salen del listado completo.
  const columns = withHeaderFilters(
    getInvoiceColumns(),
    allInvoices,
    getInvoiceHeaderFilters(),
  );

  return (
    <InvoiceRowActionsProvider value={rowActions}>
      <div className="flex flex-col space-y-3">
        <DocumentListFilters
          dates={{
            from: filters.fecha_inicio,
            to: filters.fecha_fin,
            onFromChange: (value) => setFilter("fecha_inicio", value),
            onToChange: (value) => setFilter("fecha_fin", value),
            fromLabel: "Emitidas desde",
          }}
          tercero={{
            name: "cliente",
            label: "Cliente",
            allLabel: "Todos los clientes",
            value: filters.cliente,
            options: buildDistinctFilterOptions(allInvoices, (r) => r.cliente, getClienteLabel),
            isLoading: isLoadingOptions,
            optionsError,
            fallbackLabel: (id) => `Cliente #${id}`,
            onChange: (id) => setFilter("cliente", id),
          }}
          responsable={{
            name: "vendedor",
            label: "Vendedor",
            allLabel: "Todos los vendedores",
            value: filters.vendedor,
            options: buildDistinctFilterOptions(
              allInvoices,
              (r) => r.vendedor,
              (r) => r.vendedor_nombre,
            ),
            isLoading: isLoadingOptions,
            optionsError,
            fallbackLabel: (id) => `Vendedor #${id}`,
            onChange: (id) => setFilter("vendedor", id),
          }}
          hasActiveFilters={hasActiveFilters}
          onClear={clearFilters}
        />
        {/* Alto FIJO: la tabla no se encoge por los KPIs; la página hace scroll.
            Atenuada mientras aún muestra las filas del filtro anterior. */}
        <div
          className={`h-[44rem] flex flex-col transition-opacity${isPlaceholderData ? " opacity-60" : ""}`}
          aria-busy={isPlaceholderData}
        >
          <DataTable
            ref={tableRef}
            getRowId={(row) => String(row.id)}
            columns={columns}
            data={invoices}
            paginationResetKey={JSON.stringify(filters)}
            emptyMessage={hasActiveFilters ? "No hay facturas con estos filtros." : undefined}
            searchPlaceholder="Buscar folio, pedido, cliente, vendedor o CFDI..."
            fillHeight
            onRefetch={refresh}
            isRefetching={isFetching || isFetchingAll}
            actionButton={
              <div className="flex items-center gap-2 shrink-0">
                <ListExportButtons
                  subject="facturas"
                  disabled={!hasLoaded}
                  onExcel={() => void exportCsv()}
                  onPdf={() => void exportPdf()}
                />
                {canCreate && (
                  <Button
                    variant="primary"
                    rounded="full"
                    onClick={() => setIsCreateOpen(true)}
                  >
                    + Nueva factura
                  </Button>
                )}
              </div>
            }
            isLoading={isLoading}
            isError={isInitialError}
            errorTitle="Error al cargar las facturas"
            errorMessage={listErrorMessage(error, "No se pudo cargar la información.")}
            onErrorRetry={retry}
            loadingAriaLabel="Cargando facturas"
          />
        </div>

        <CreateInvoiceDialog
          open={isCreateOpen}
          onOpenChange={setIsCreateOpen}
          pendingCreate={pendingCreate}
        />
        <InvoiceCancelDialog
          invoice={invoiceToCancel}
          open={invoiceToCancel !== null}
          onOpenChange={(open) => {
            if (!open) setInvoiceToCancel(null);
          }}
        />
        <CancelledInvoiceCfdiCancelDialog
          invoice={invoiceCfdiToCancel}
          open={invoiceCfdiToCancel !== null}
          onOpenChange={(open) => {
            if (!open) setInvoiceCfdiToCancel(null);
          }}
        />
        {/* Confirmación del correo: vive aquí y no en la celda, como la
          cancelación. Muestra la foto preparada (`useDialogSession`: sobrevive a la
          animación de cierre), que es lo que se envía. */}
        {emailDialog && (
          <InvoiceSendEmailConfirmDialog
            key={emailDialog.sessionId}
            {...emailDialog.props}
          />
        )}
      </div>
    </InvoiceRowActionsProvider>
  );
};
