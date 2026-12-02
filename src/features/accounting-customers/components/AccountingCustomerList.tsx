"use client";

import { useRef } from "react";
import { DataTable, type DataTableHandle } from "@/src/components/DataTable";
import { FormSelect } from "@/src/components/FormSelect";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { useListExport } from "@/src/hooks/useListExport";
import { useUrlFilters } from "@/src/hooks/useUrlFilters";
import { listErrorMessage } from "@/src/utils/listErrorMessage";
import { urlFiltersMatch } from "@/src/utils/urlFiltersMatch";
import {
  ACCOUNTING_CUSTOMERS_TABLE,
  accountingCustomerListParams,
  isBajasView,
} from "../constants/accountingCustomersTable";
import type { AccountingCustomer } from "../interfaces/accounting-customer.interface";
import { accountingCustomerColumns } from "./AccountingCustomerColumns";
import { useAccountingCustomerList } from "../hooks/useAccountingCustomers";
import { ACCOUNTING_CUSTOMER_EXPORT_COLUMNS } from "../utils/accountingCustomerExport";

/** Qué clientes lista la vista: los activos (por defecto del backend) o los dados de baja. */
type AccountingCustomerEstatus = "activos" | "bajas";

/**
 * Clientes de contabilidad con el formato de Facturación (EC-1011), de solo
 * lectura. El estatus es un filtro de SERVIDOR que vive en la URL
 * (`ACCOUNTING_CUSTOMERS_TABLE`; la página envuelve la lista en `<Suspense>`):
 * el backend devuelve activos o dados de baja, nunca ambos. La búsqueda, el
 * orden y la página son de la tabla, en memoria.
 */
export const AccountingCustomerList = () => {
  const { filters, setFilter } = useUrlFilters(ACCOUNTING_CUSTOMERS_TABLE);
  const bajas = isBajasView(filters);
  const params = accountingCustomerListParams(filters);
  const {
    customers,
    hasLoaded,
    isLoading,
    isFetching,
    isPlaceholderData,
    isInitialError,
    error,
    refetch,
  } = useAccountingCustomerList(params);

  // Excel/PDF: EXACTAMENTE las filas que deja ver la tabla (búsqueda y orden),
  // y solo si son las de la vista vigente. `hasLoaded` es `false` mientras se
  // ven las filas de la vista anterior; la URL se revisa aparte porque cambia un
  // instante antes que este render.
  const tableRef = useRef<DataTableHandle<AccountingCustomer>>(null);
  const { exportCsv, exportPdf } = useListExport({
    getRows: () => {
      if (
        !hasLoaded ||
        !urlFiltersMatch(ACCOUNTING_CUSTOMERS_TABLE, filters, window.location.search)
      ) {
        throw new Error("Los clientes aún se están actualizando. Intenta de nuevo.");
      }
      return tableRef.current?.getFilteredRows() ?? [];
    },
    columns: ACCOUNTING_CUSTOMER_EXPORT_COLUMNS,
    title: bajas ? "Clientes dados de baja" : "Clientes activos",
    brand: "ERP LAZZAR · Finanzas",
    fileName: bajas ? "clientes-bajas" : "clientes",
    summary: (rows) => `${rows.length} cliente${rows.length === 1 ? "" : "s"}`,
  });

  return (
    <div className="flex flex-col space-y-3">
      <section className="grid grid-cols-1 md:grid-cols-4 gap-4 bg-white dark:bg-zinc-900 rounded-2xl border border-slate-200 dark:border-white/5 p-5">
        <FormSelect
          label="Estatus"
          name="estatus"
          value={bajas ? "bajas" : "activos"}
          onChange={(event) =>
            setFilter(
              "activo",
              (event.target.value as AccountingCustomerEstatus) === "bajas" ? false : undefined,
            )
          }
          options={[
            { value: "activos", label: "Activos" },
            { value: "bajas", label: "Dados de baja" },
          ]}
        />
      </section>

      {/* Alto FIJO: la página hace scroll. Atenuada mientras aún muestra las
          filas de la vista anterior. */}
      <div
        className={`h-[44rem] flex flex-col transition-opacity${isPlaceholderData ? " opacity-60" : ""}`}
        aria-busy={isPlaceholderData}
      >
        <DataTable
          ref={tableRef}
          columns={accountingCustomerColumns}
          data={customers}
          rowsInert={isPlaceholderData}
          searchPlaceholder="Buscar por nombre, razón social, RFC o correo..."
          fillHeight
          onRefetch={refetch}
          // La primera carga de la otra vista ya la indican las filas atenuadas.
          isRefetching={isFetching && !isPlaceholderData}
          isLoading={isLoading}
          // Solo si la vista pedida nunca cargó (`isInitialError`): un refetch
          // fallido conserva la tabla y avisa por toast.
          isError={isInitialError}
          errorTitle="Error al cargar los clientes"
          errorMessage={listErrorMessage(error, "No se pudo cargar la información.")}
          onErrorRetry={refetch}
          emptyMessage={bajas ? "No hay clientes dados de baja." : "No hay clientes activos."}
          loadingAriaLabel="Cargando clientes"
          getRowId={(row) => String(row.id)}
          // Cambiar de estatus vuelve a la página 1 sin perder orden, búsqueda ni columnas.
          paginationResetKey={bajas ? "bajas" : "activos"}
          actionButton={
            <ListExportButtons
              subject="clientes"
              disabled={!hasLoaded}
              onExcel={() => void exportCsv()}
              onPdf={() => void exportPdf()}
            />
          }
        />
      </div>
    </div>
  );
};
