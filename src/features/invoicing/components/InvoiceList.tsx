"use client";

import { useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { DataTable, type DataTableHandle } from "@/src/components/DataTable";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { useListExport } from "@/src/hooks/useListExport";
import { INVOICE_EXPORT_COLUMNS } from "../utils/invoiceExport";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import { hasPermission } from "@/src/utils/permissions";
import { isInitialLoadError } from "@/src/utils/isInitialLoadError";
import { Button } from "@/src/components/Button";
import { FormSelect } from "@/src/components/FormSelect";
import { DateParamInput } from "@/src/components/DateParamInput";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import { getInvoiceColumns, getInvoiceHeaderFilters } from "./InvoiceColumns";
import { CreateInvoiceDialog } from "./CreateInvoiceDialog";
import { InvoiceCancelDialog } from "./InvoiceCancelDialog";
import { CancelledInvoiceCfdiCancelDialog } from "./CancelledInvoiceCfdiCancelDialog";
import { InvoiceSendEmailConfirmDialog } from "./InvoiceSendEmailConfirmDialog";
import {
  canCancelCancelledInvoiceCfdi,
  canCancelInvoice,
} from "../utils/invoiceCancellation";
import { FINANCE_WRITE_PERMISSION } from "@/src/constants/financePermissions";
import type { InvoiceListRow } from "../interfaces/invoice.interface";
import { useInvoices } from "../hooks/useInvoices";
import {
  InvoiceRowActionsProvider,
  useInvoiceListDocumentActions,
} from "../hooks/useInvoiceListDocumentActions";

/** Opciones únicas (id → nombre) ordenadas por nombre; ignora ids nulos o sin nombre. */
const distinctOptions = (
  rows: InvoiceListRow[],
  getId: (row: InvoiceListRow) => number | null,
  getLabel: (row: InvoiceListRow) => string,
) => {
  const map = new Map<number, string>();
  for (const row of rows) {
    const id = getId(row);
    const label = getLabel(row);
    if (id !== null && label && !map.has(id)) map.set(id, label);
  }
  return [...map]
    .map(([value, label]) => ({ value: String(value), label }))
    .sort((a, b) => a.label.localeCompare(b.label, "es"));
};

export const InvoiceList = () => {
  // Sin las eliminadas (baja lógica): su página de detalle conserva el aviso.
  // Rango de fechas de emisión: lo filtra el backend (`fecha_desde`/`fecha_hasta`).
  const [fechaDesde, setFechaDesde] = useState("");
  const [fechaHasta, setFechaHasta] = useState("");
  const [clienteId, setClienteId] = useState("");
  // El backend no filtra por vendedor: se filtra en memoria sobre lo cargado.
  const [vendedorId, setVendedorId] = useState("");
  const params = {
    ...(clienteId ? { cliente: Number(clienteId) } : {}),
    ...(fechaDesde ? { fecha_desde: fechaDesde } : {}),
    ...(fechaHasta ? { fecha_hasta: fechaHasta } : {}),
  };
  const {
    invoices,
    hasLoaded,
    isLoading,
    isError,
    error,
    refetch,
    isFetching,
  } = useInvoices({ excludeDeleted: true, params });
  // Opciones de los selects: del listado COMPLETO (la consulta de los KPIs), así
  // no se encogen al filtrar.
  const { invoices: allInvoices } = useInvoices({ excludeDeleted: true });
  const clienteOptions = distinctOptions(
    allInvoices,
    (r) => r.cliente,
    (r) => r.cliente_nombre || `Cliente #${r.cliente}`,
  );
  const vendedorOptions = distinctOptions(
    allInvoices,
    (r) => r.vendedor,
    (r) => r.vendedor_nombre ?? "",
  );
  const rows = vendedorId
    ? invoices.filter((r) => String(r.vendedor) === vendedorId)
    : invoices;
  const hasFilters = Boolean(
    fechaDesde || fechaHasta || clienteId || vendedorId,
  );

  const [isCreateOpen, setIsCreateOpen] = useState(false);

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

  // Solo se trata como error "de pantalla completa" cuando la consulta nunca
  // cargó con éxito; un error de refetch transitorio no debe descartar la
  // tabla ya cargada (perdiendo orden, paginación, búsqueda y filtros del
  // usuario), incluso si el conjunto cargado estaba vacío.
  const showError = isInitialLoadError(isError, hasLoaded);

  // Correo del menú de cada fila: una sola instancia, por contexto.
  const { emailDialog, ...documentActions } = useInvoiceListDocumentActions();
  const rowActions = {
    ...documentActions,
    canCancel: (invoice: InvoiceListRow) =>
      canCancelInvoice(invoice, session?.user),
    onCancel: setInvoiceToCancel,
    canCancelCfdi: (invoice: InvoiceListRow) =>
      canCancelCancelledInvoiceCfdi(invoice, session?.user),
    onCancelCfdi: setInvoiceCfdiToCancel,
  };

  // Excel/PDF: EXACTAMENTE las filas que deja ver la tabla (filtros, búsqueda y orden).
  const tableRef = useRef<DataTableHandle<InvoiceListRow>>(null);
  const { exportCsv, exportPdf } = useListExport({
    getRows: () => tableRef.current?.getFilteredRows() ?? [],
    columns: INVOICE_EXPORT_COLUMNS,
    title: "Facturas",
    fileName: "facturas",
    summary: (rows) => `${rows.length} factura${rows.length === 1 ? "" : "s"}`,
  });

  // Las opciones de los filtros de encabezado se arman con el listado completo.
  const columns = withHeaderFilters(
    getInvoiceColumns(),
    rows,
    getInvoiceHeaderFilters(),
  );

  return (
    <InvoiceRowActionsProvider value={rowActions}>
      <div className="flex flex-col space-y-3">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-44">
            <DateParamInput
              label="Emitidas desde"
              name="fecha_desde"
              value={fechaDesde}
              max={fechaHasta || undefined}
              onCommit={setFechaDesde}
              isAcceptable={(value) => !fechaHasta || value <= fechaHasta}
            />
          </div>
          <div className="w-44">
            <DateParamInput
              label="Hasta"
              name="fecha_hasta"
              value={fechaHasta}
              min={fechaDesde || undefined}
              onCommit={setFechaHasta}
              isAcceptable={(value) => !fechaDesde || value >= fechaDesde}
            />
          </div>
          <div className="w-60">
            <FormSelect
              label="Cliente"
              name="cliente"
              value={clienteId}
              onChange={(event) => setClienteId(event.target.value)}
              options={[
                { value: "", label: "Todos los clientes" },
                ...clienteOptions,
              ]}
            />
          </div>
          <div className="w-56">
            <FormSelect
              label="Vendedor"
              name="vendedor"
              value={vendedorId}
              onChange={(event) => setVendedorId(event.target.value)}
              options={[
                { value: "", label: "Todos los vendedores" },
                ...vendedorOptions,
              ]}
            />
          </div>
          {hasFilters && (
            <Button
              variant="secondary"
              onClick={() => {
                setFechaDesde("");
                setFechaHasta("");
                setClienteId("");
                setVendedorId("");
              }}
            >
              Limpiar filtros
            </Button>
          )}
        </div>
        {/* Alto FIJO: la tabla no se encoge por los KPIs; la página hace scroll. */}
        <div className="h-[44rem] flex flex-col">
          <DataTable
            ref={tableRef}
            getRowId={(row) => String(row.id)}
            columns={columns}
            data={rows}
            baseDataCount={rows.length}
            searchPlaceholder="Buscar folio, pedido, cliente, vendedor o CFDI..."
            fillHeight
            onRefetch={refetch}
            isRefetching={isFetching}
            actionButton={
              <div className="flex items-center gap-2 shrink-0">
                <ListExportButtons
                  subject="facturas"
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
            isError={showError}
            errorTitle="Error al cargar las facturas"
            errorMessage={extractErrorMessage(
              error,
              "No se pudo cargar la información.",
            )}
            loadingAriaLabel="Cargando facturas"
          />
        </div>

        <CreateInvoiceDialog
          open={isCreateOpen}
          onOpenChange={setIsCreateOpen}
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
