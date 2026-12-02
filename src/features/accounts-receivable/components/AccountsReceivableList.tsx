"use client";

import { useRef, useState } from "react";
import toast from "react-hot-toast";
import { useSession } from "next-auth/react";
import { DataTable, type DataTableHandle } from "@/src/components/DataTable";
import { DocumentListFilters } from "@/src/components/DocumentListFilters";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { hasPermission } from "@/src/utils/permissions";
import { FINANCE_WRITE_PERMISSION } from "@/src/constants/financePermissions";
import { WarningFilledIcon, RejectIcon } from "@/src/components/Icons";
import { formatCurrencyTotalsInline } from "@/src/components/CurrencyTotalsValue";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import { useListExport } from "@/src/hooks/useListExport";
import { useUrlFilters } from "@/src/hooks/useUrlFilters";
import { buildDistinctFilterOptions } from "@/src/utils/columnFilterOptions";
import { listErrorMessage } from "@/src/utils/listErrorMessage";
import { urlFiltersMatch } from "@/src/utils/urlFiltersMatch";
import {
  getAccountsReceivableColumns,
  getAccountsReceivableHeaderFilters,
} from "./AccountsReceivableColumns";
import { AccountsReceivableDetailDialog } from "./AccountsReceivableDetailDialog";
import { AccountsReceivableAgingSummary } from "./AccountsReceivableAgingSummary";
import { RegisterPendingInvoiceDialog } from "./RegisterPendingInvoiceDialog";
import { ACCOUNTS_RECEIVABLE_TABLE } from "../constants/accountsReceivableTable";
import { useCuentasPorCobrar } from "../hooks/useCuentasPorCobrar";
import { AccountsReceivableRowActionsProvider } from "../hooks/useAccountsReceivableRowActions";
import type { CuentaPorCobrarRow } from "../interfaces/accounts-receivable.interface";
import {
  computeAgingBuckets,
  computeCxcKpis,
  mapCuentasToRows,
} from "../utils/accounts-receivable.utils";
import { CXC_EXPORT_COLUMNS } from "../utils/cxcExport";
import { getClienteLabel } from "../utils/cxcLabels";

const ROWS_LOADING = "Espera a que termine de cargar el filtro.";
const OPTIONS_ERROR = "No se pudieron cargar las opciones. Usa «Actualizar datos».";

/**
 * Listado de CxC con el formato de Facturación (`InvoiceList`, molde de
 * `CreditNoteList`). Fechas de emisión, cliente y vendedor filtran en el
 * SERVIDOR y viven en la URL (`ACCOUNTS_RECEIVABLE_TABLE`; la vista envuelve la
 * lista en `<Suspense>`). La búsqueda, el orden, la página y los filtros de
 * encabezado (estatus y vencida) son de la tabla, en memoria: el endpoint no
 * pagina.
 *
 * La alerta de vencidas y la antigüedad salen SIEMPRE de la lista completa (la
 * misma consulta que los KPIs de `AccountsReceivableStats` y que las opciones
 * de los filtros), nunca de la filtrada.
 *
 * `today` es el día del backend ("YYYY-MM-DD") que calcula UNA vez
 * `AccountsReceivableView` y comparte con los indicadores y el detalle.
 */
export const AccountsReceivableList = ({ today }: { today: string }) => {
  const { filters, setFilter, hasActiveFilters, clearFilters } =
    useUrlFilters(ACCOUNTS_RECEIVABLE_TABLE);
  const {
    cuentas,
    hasLoaded,
    isLoading,
    isFetching,
    isPlaceholderData,
    isInitialError,
    error,
    refetch,
  } = useCuentasPorCobrar(filters);
  // La lista COMPLETA (sin filtros; la misma consulta de arriba si no hay
  // ninguno). De ella salen la alerta, la antigüedad y las opciones de los
  // filtros, que así no cambian al filtrar.
  const {
    cuentas: allCuentas,
    isLoading: isLoadingAll,
    isFetching: isFetchingAll,
    isInitialError: isErrorAll,
    refetch: refetchAll,
  } = useCuentasPorCobrar();
  const optionsError = isErrorAll ? OPTIONS_ERROR : undefined;
  // Sin filtros, la lista completa es la misma consulta: basta con `refetch`.
  // Con filtros, "Actualizar datos" también la relee (de ella salen los
  // resúmenes y lo que se ve al limpiar los filtros). "Reintentar" solo si
  // nunca cargó.
  const refresh = () => {
    void refetch();
    if (hasActiveFilters) void refetchAll();
  };
  const retry = () => {
    void refetch();
    if (isErrorAll && hasActiveFilters) void refetchAll();
  };

  const [bannerDismissed, setBannerDismissed] = useState(false);
  // Detalle abierto, por id: el diálogo trae su propia cuenta, así que sigue
  // abierto (y se refresca) aunque la fila salga del filtro o de la página.
  const [openDetailId, setOpenDetailId] = useState<number | null>(null);

  // Ver el listado exige `R-CONTABILIDAD-CXC` o `R-CONTABILIDAD` (ver `routePermissions`);
  // registrar una CxC (`POST /finanzas/facturas/registrar-pendiente-cobro/`) es
  // una escritura de Finanzas y exige `FINANCE_WRITE_PERMISSION` (EC-711); sin
  // él el botón se oculta. `hasPermission` ya cortocircuita para el rol "admin".
  const { data: session } = useSession();
  const canCreate = hasPermission(FINANCE_WRITE_PERMISSION, session?.user);

  const rows = mapCuentasToRows(cuentas, today);
  const kpis = computeCxcKpis(allCuentas, today);
  const agingGroups = computeAgingBuckets(allCuentas, today);
  const columns = withHeaderFilters(
    getAccountsReceivableColumns(),
    mapCuentasToRows(allCuentas, today),
    getAccountsReceivableHeaderFilters(),
  );

  const showBanner = !isErrorAll && !bannerDismissed && kpis.cuentasVencidas > 0;

  // Una acción del menú de FILA no procede mientras se ven las filas del filtro
  // anterior. `rowsInert` no basta: un menú ya abierto vive en un portal.
  const rowActions = {
    onViewDetail: (cuenta: CuentaPorCobrarRow) => {
      if (isPlaceholderData) toast.error(ROWS_LOADING, { id: "cxc-rows-loading" });
      else setOpenDetailId(cuenta.id);
    },
  };

  // Excel/PDF: EXACTAMENTE las filas que deja ver la tabla (filtros, búsqueda y
  // orden), y solo si son las del filtro vigente. `hasLoaded` es `false` en la
  // carga, en el error y mientras se ven las filas del filtro anterior; la URL
  // se revisa aparte porque cambia un instante antes que este render.
  const tableRef = useRef<DataTableHandle<CuentaPorCobrarRow>>(null);
  const { exportCsv, exportPdf } = useListExport({
    getRows: () => {
      if (
        !hasLoaded ||
        !urlFiltersMatch(ACCOUNTS_RECEIVABLE_TABLE, filters, window.location.search)
      ) {
        throw new Error("Las cuentas por cobrar aún se están actualizando. Intenta de nuevo.");
      }
      return tableRef.current?.getFilteredRows() ?? [];
    },
    columns: CXC_EXPORT_COLUMNS,
    title: "Cuentas por cobrar",
    brand: "ERP LAZZAR · Finanzas",
    fileName: "cuentas-por-cobrar",
    summary: (exported) =>
      `${exported.length} cuenta${exported.length === 1 ? "" : "s"} por cobrar`,
  });

  // `DataTable` se monta SIEMPRE: recibe `isLoading`/`isError` y alterna solo su
  // cuerpo, así que el toolbar (búsqueda, refrescar, exportar y "Registrar
  // CxC") sigue disponible durante la carga, ante un error y mientras carga un
  // filtro nuevo. En este último caso solo se bloquean las FILAS
  // (`rowsInert`), que son las del filtro anterior, y la exportación.
  return (
    <div className="space-y-6">
      {/* Alerta de cuentas vencidas (lista completa) */}
      {showBanner && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 dark:border-amber-800/50 bg-amber-50 dark:bg-amber-900/20 px-4 py-3">
          <WarningFilledIcon className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="flex-1 text-sm">
            <p className="font-semibold text-amber-800 dark:text-amber-300">Cuentas vencidas</p>
            <p className="text-amber-700 dark:text-amber-400">
              Tienes {kpis.cuentasVencidas}{" "}
              {kpis.cuentasVencidas === 1 ? "cuenta vencida" : "cuentas vencidas"} por un total
              de{" "}
              <span className="font-semibold tabular-nums">
                {formatCurrencyTotalsInline(kpis.totalVencido)}
              </span>
              .
            </p>
          </div>
          <button
            type="button"
            onClick={() => setBannerDismissed(true)}
            aria-label="Descartar alerta"
            className="p-1 rounded-lg text-amber-500 hover:bg-amber-100 dark:hover:bg-amber-500/10 transition-colors cursor-pointer"
          >
            <RejectIcon className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Antigüedad de saldos (lista completa; oculta si nunca cargó) */}
      {!isErrorAll && (
        <AccountsReceivableAgingSummary groups={agingGroups} isLoading={isLoadingAll} />
      )}

      <AccountsReceivableRowActionsProvider value={rowActions}>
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
              options: buildDistinctFilterOptions(allCuentas, (r) => r.cliente, getClienteLabel),
              isLoading: isLoadingAll,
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
                allCuentas,
                (r) => r.vendedor,
                (r) => r.vendedor_nombre,
              ),
              isLoading: isLoadingAll,
              optionsError,
              fallbackLabel: (id) => `Vendedor #${id}`,
              onChange: (id) => setFilter("vendedor", id),
            }}
            hasActiveFilters={hasActiveFilters}
            onClear={clearFilters}
          />
          {/* Alto FIJO: la página hace scroll. */}
          <div className="h-[44rem] flex flex-col">
            <DataTable
              ref={tableRef}
              columns={columns}
              data={rows}
              // Las del filtro anterior ya no se actualizan: no se actúa sobre ellas.
              rowsInert={isPlaceholderData}
              paginationResetKey={JSON.stringify(filters)}
              emptyMessage={
                hasActiveFilters
                  ? "No hay cuentas por cobrar con estos filtros."
                  : "No hay cuentas por cobrar registradas."
              }
              searchPlaceholder="Buscar CxC, factura, cliente, vendedor o CFDI..."
              fillHeight
              onRefetch={refresh}
              // La primera carga de un filtro ya la indican las filas atenuadas: no
              // desactiva "Actualizar datos".
              isRefetching={(isFetching && !isPlaceholderData) || isFetchingAll}
              isLoading={isLoading}
              isError={isInitialError}
              errorTitle="Error al cargar las cuentas por cobrar"
              errorMessage={listErrorMessage(error, "No se pudo cargar la información.")}
              onErrorRetry={retry}
              loadingAriaLabel="Cargando cuentas por cobrar"
              getRowId={(row) => String(row.id)}
              // Sin permiso de escritura no hay alta: el botón se oculta.
              actionButton={
                <div className="flex items-center gap-2 shrink-0">
                  <ListExportButtons
                    subject="cuentas por cobrar"
                    disabled={!hasLoaded}
                    onExcel={() => void exportCsv()}
                    onPdf={() => void exportPdf()}
                  />
                  {canCreate && <RegisterPendingInvoiceDialog />}
                </div>
              }
            />
          </div>
        </div>
      </AccountsReceivableRowActionsProvider>

      {/* Montado solo al abrir: el diálogo —y su `useCuentaPorCobrarDetail`— no
          existe hasta entonces, así que la tabla no dispara peticiones de detalle. */}
      {openDetailId !== null && (
        <AccountsReceivableDetailDialog
          cuentaId={openDetailId}
          today={today}
          open={true}
          onOpenChange={(open) => {
            if (!open) setOpenDetailId(null);
          }}
        />
      )}
    </div>
  );
};
