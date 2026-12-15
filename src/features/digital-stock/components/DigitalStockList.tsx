"use client";

import { useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { DataTable } from "@/src/components/DataTable";
import { SegmentedControl } from "@/src/components/SegmentedControl";
import { useCompanyBranches } from "@/src/features/branches/hooks/useCompanyBranches";
import { useSessionCompanyId } from "@/src/features/workspace/hooks/useSessionCompany";
import type { PedidoDetailOrigin } from "@/src/features/orders/constants/pedidoDetailOrigins";
import type { StockDigitalFila } from "../interfaces/digital-stock.interface";
import {
  DIGITAL_STOCK_KEY,
  DIGITAL_STOCK_VIEW_PARAM,
  digitalStockViewFrom,
  type DigitalStockModule,
  type DigitalStockView,
} from "../constants/digitalStockTable";
import { useDigitalStockTable } from "../hooks/useDigitalStockTable";
import { DigitalStockRowActionsProvider } from "../hooks/useDigitalStockRowActions";
import { getDigitalStockColumns } from "./DigitalStockColumns";
import { DigitalStockDetailDialog } from "./DigitalStockDetailDialog";
import { DigitalStockFilters } from "./DigitalStockFilters";
import { DigitalStockMatrixView } from "./DigitalStockMatrixView";
import { DigitalStockSearchBar } from "./DigitalStockSearchBar";
import { digitalStockSucursalId } from "../utils/digitalStockBranch";

/**
 * Origen con que los folios de pedido del detalle abren `/orders/[id]`: cada
 * módulo (Ventas, Mesa de Control) vuelve a SU pantalla de stock digital.
 */
const PEDIDO_ORIGIN: Record<DigitalStockModule, PedidoDetailOrigin> = {
  sales: "sales-digital-stock",
  operations: "operations-digital-stock",
};

/** Matriz (producto → color → tallas, como la lista de los vendedores) o una fila por SKU con todas sus cifras. */
const VIEW_OPTIONS: { value: DigitalStockView; label: string }[] = [
  { value: "producto", label: "Por producto" },
  { value: "sku", label: "Por SKU" },
];

interface DigitalStockListProps {
  /** Módulo que monta la pantalla (Ventas o Mesa de Control). */
  module: DigitalStockModule;
}

interface DigitalStockListBodyProps extends DigitalStockListProps {
  view: DigitalStockView;
  onViewChange: (view: DigitalStockView) => void;
}

const DigitalStockListBody = ({ module, view, onViewChange }: DigitalStockListBodyProps) => {
  const table = useDigitalStockTable(view);
  const queryClient = useQueryClient();
  const { branches, isLoading: isBranchesLoading } = useCompanyBranches(useSessionCompanyId());

  // El diálogo vive AQUÍ y no en la celda: la celda se desmonta al refrescar,
  // paginar o filtrar. `open` va aparte para que el contenido no se vacíe
  // durante la animación de cierre.
  // La sucursal va con la fila: el detalle se pide con la misma con que se vio.
  const [detailTarget, setDetailTarget] = useState<{
    fila: StockDigitalFila;
    sucursal: number | undefined;
  } | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);

  const { server } = table.tableProps;
  const openDetail = (fila: StockDigitalFila) => {
    setDetailTarget({
      fila,
      sucursal: digitalStockSucursalId(table.state.filters.sucursal),
    });
    setIsDetailOpen(true);
  };
  const refetchAll = () => queryClient.invalidateQueries({ queryKey: DIGITAL_STOCK_KEY });

  return (
    <DigitalStockRowActionsProvider
      value={{
        onViewDetail: openDetail,
      }}
    >
      <div className="space-y-4">
        {server.search && (
          <DigitalStockSearchBar
            value={server.search.value}
            committedValue={server.search.committedValue ?? ""}
            onChange={server.search.onChange}
            isFetching={table.isTransitioning}
            total={table.total}
            unit={view}
          />
        )}

        <DigitalStockFilters
          filters={table.state.filters}
          setFilter={table.setFilter}
          branches={branches}
          isBranchesLoading={isBranchesLoading}
          defaultBranchId={table.defaultBranchId}
          hasActiveFilters={!table.isDefaultView}
          onClearFilters={table.clear}
        />

        <div className="flex items-center justify-between gap-3">
          <SegmentedControl options={VIEW_OPTIONS} value={view} onChange={onViewChange} />
        </div>

        {view === "producto" ? (
          <DigitalStockMatrixView
            rows={table.rows}
            page={server.pagination.page}
            pageSize={server.pagination.pageSize}
            total={table.total}
            onPageChange={server.pagination.onPageChange}
            isLoading={table.tableProps.isLoading}
            isError={table.tableProps.isError}
            errorMessage={table.tableProps.errorMessage ?? "No se pudo cargar el stock digital."}
            onRetry={table.tableProps.onErrorRetry}
            isTransitioning={table.isTransitioning}
            hasActiveCriteria={!table.isDefaultView}
            onClearCriteria={table.clear}
            onViewDetail={openDetail}
          />
        ) : (
          <div className="h-[44rem] flex flex-col">
            <DataTable
              columns={getDigitalStockColumns({ module })}
              fillHeight
              {...table.tableProps}
              // La búsqueda vive en el buscador de arriba, compartido por las dos vistas.
              server={{ ...server, search: undefined }}
              // Invalida el PREFIJO: refresca también el detalle abierto.
              onRefetch={refetchAll}
              getRowId={(row) => String(row.variante_id)}
              emptyMessage="No hay SKUs de producto terminado"
              errorTitle="Error al cargar el stock digital"
              loadingAriaLabel="Cargando stock digital"
            />
          </div>
        )}
      </div>

      <DigitalStockDetailDialog
        target={detailTarget}
        open={isDetailOpen}
        onOpenChange={setIsDetailOpen}
        module={module}
        pedidoOrigin={PEDIDO_ORIGIN[module]}
      />
    </DigitalStockRowActionsProvider>
  );
};

/**
 * Stock digital (EC-977), por producto o por SKU, solo lectura y en MODO SERVIDOR: filtros,
 * búsqueda y paginación los resuelve el backend y su estado vive en la URL
 * (`useDigitalStockTable`). Por eso la página lo envuelve en `<Suspense>`. La
 * misma pantalla se monta en Ventas y en Mesa de Control.
 */
export const DigitalStockList = ({ module }: DigitalStockListProps) => {
  const pathname = usePathname();
  const view = digitalStockViewFrom(useSearchParams().get(DIGITAL_STOCK_VIEW_PARAM));

  // La vista va en la URL (`?vista=sku`) para que sobreviva a una recarga o a
  // un enlace. Filtros y búsqueda se conservan; la página y su tamaño no,
  // porque en una vista cuentan productos y en la otra SKUs.
  const changeView = (next: DigitalStockView) => {
    if (next === view) return;
    const query = new URLSearchParams(window.location.search);
    query.delete("page");
    query.delete("page_size");
    if (next === "sku") query.set(DIGITAL_STOCK_VIEW_PARAM, next);
    else query.delete(DIGITAL_STOCK_VIEW_PARAM);
    const qs = query.toString();
    window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
  };

  // `key`: cada vista monta su propia tabla (otra definición, otra paginación).
  return <DigitalStockListBody key={view} module={module} view={view} onViewChange={changeView} />;
};
