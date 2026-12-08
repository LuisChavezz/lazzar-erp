"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { useQueryClient } from "@tanstack/react-query";
import { DataTable } from "@/src/components/DataTable";
import { DocumentListFilters } from "@/src/components/DocumentListFilters";
import { STOCK_MOVEMENTS_QUERY_KEY } from "@/src/constants/stockQueryKeys";
import { useCompanyBranches } from "@/src/features/branches/hooks/useCompanyBranches";
import { useSessionCompanyId } from "@/src/features/workspace/hooks/useSessionCompany";
import { hasPermission } from "@/src/utils/permissions";
import {
  useStockMovementsFiltros,
  useStockMovementsResumen,
  useStockMovementsTable,
} from "../hooks/useStockMovementsTable";
import { getStockMovementsColumns } from "./StockMovementsColumns";
import { StockMovementDetailDialog } from "./StockMovementDetailDialog";
import { StockMovementForm } from "./StockMovementForm";
import { StockMovementsStats } from "./StockMovementsStats";

/**
 * Movimientos de inventario (Configuración, `?view=stock-movements`) en MODO
 * SERVIDOR (EC-1039): el ledger (`GET /inventarios/movimientos/?vista=lista`)
 * con filtros, búsqueda, orden y página resueltos por el backend y guardados en
 * la URL con el prefijo `mov_`. Las tarjetas salen de `resumen/` con los MISMOS
 * criterios, así que cuentan todo el conjunto filtrado y no solo la página.
 *
 * Tipo y usuario se filtran en el encabezado (opciones de `filtros/`); almacén,
 * sucursal y fechas en la barra de arriba, con opciones también de `filtros/`
 * (las sucursales desde nucleo-erp#1753).
 *
 * El detalle se abre desde el menú de la fila y su estado vive aquí, nunca en
 * la celda.
 */
export function StockMovementsView() {
  const table = useStockMovementsTable();
  const queryClient = useQueryClient();
  const resumen = useStockMovementsResumen(table.criteria);
  const filtros = useStockMovementsFiltros();
  const { setFilter } = table;
  const { filters } = table.state;

  // `filtros/` solo trae sucursales con movimientos. Si la de la URL no está ahí,
  // su nombre sale del catálogo de la empresa, que solo se pide en ese caso.
  const sucursales = filtros.data?.sucursales ?? [];
  const sucursalSinMovimientos =
    filters.sucursal !== undefined &&
    filtros.data !== undefined &&
    !sucursales.some((s) => s.id === filters.sucursal);
  const sessionCompanyId = useSessionCompanyId();
  const { branches } = useCompanyBranches(sucursalSinMovimientos ? sessionCompanyId : null);

  // Registrar un movimiento exige `C-CONFIGURACION` (esta vista se alcanza
  // desde /config, cuya lectura ya exige R-CONFIGURACION). `hasPermission` ya
  // cortocircuita para el rol "admin".
  const { data: session } = useSession();
  const canCreate = hasPermission("C-CONFIGURACION", session?.user);

  // La barra limpia SOLO sus filtros (como Facturación y Facturas de
  // proveedor): la búsqueda y los filtros de encabezado se quedan.
  const BAR_FILTERS = ["fecha_desde", "fecha_hasta", "almacen", "sucursal"] as const;
  const hasBarFilters = BAR_FILTERS.some((key) => filters[key] !== undefined);
  const clearBarFilters = () => BAR_FILTERS.forEach((key) => setFilter(key, undefined));

  const [detailId, setDetailId] = useState<number | null>(null);
  const columns = getStockMovementsColumns({ onViewDetail: setDetailId });

  return (
    <div className="space-y-6">
      <StockMovementsStats
        resumen={resumen.data}
        isFiltered={table.hasActiveCriteria}
        isError={resumen.isInitialError}
      />

      <div className="flex flex-col space-y-3">
        <DocumentListFilters
          dates={{
            from: filters.fecha_desde,
            to: filters.fecha_hasta,
            onFromChange: (value) => setFilter("fecha_desde", value),
            onToChange: (value) => setFilter("fecha_hasta", value),
          }}
          tercero={{
            name: "almacen",
            label: "Almacén",
            allLabel: "Todos los almacenes",
            value: filters.almacen,
            options: (filtros.data?.almacenes ?? []).map((a) => ({
              value: String(a.id),
              label: a.nombre || `Almacén #${a.id}`,
            })),
            isLoading: filtros.isLoading,
            optionsError: filtros.isInitialError ? "No se pudieron cargar los almacenes." : undefined,
            fallbackLabel: (id) => `Almacén #${id}`,
            onChange: (id) => setFilter("almacen", id),
          }}
          responsable={{
            name: "sucursal",
            label: "Sucursal",
            allLabel: "Todas las sucursales",
            value: filters.sucursal,
            options: sucursales.map((s) => ({
              value: String(s.id),
              label: s.nombre || `Sucursal #${s.id}`,
            })),
            isLoading: filtros.isLoading,
            optionsError: filtros.isInitialError ? "No se pudieron cargar las sucursales." : undefined,
            fallbackLabel: (id) => branches.find((b) => b.id === id)?.nombre || `Sucursal #${id}`,
            onChange: (id) => setFilter("sucursal", id),
          }}
          hasActiveFilters={hasBarFilters}
          onClear={clearBarFilters}
        />
        <DataTable
          columns={columns}
          {...table.tableProps}
          // Invalida el PREFIJO: lista, tarjetas (`resumen/`) y catálogos de
          // filtros se releen juntos, como en `PickingView`.
          onRefetch={() => queryClient.invalidateQueries({ queryKey: STOCK_MOVEMENTS_QUERY_KEY })}
          getRowId={(row) => String(row.id)}
          searchPlaceholder="Buscar folio, usuario, SKU o producto..."
          emptyMessage="No hay movimientos registrados."
          actionButton={canCreate ? <StockMovementForm /> : undefined}
          errorTitle="Error al cargar movimientos de inventario"
          loadingAriaLabel="Cargando movimientos"
        />
      </div>

      {detailId !== null && (
        <StockMovementDetailDialog
          movementId={detailId}
          open={true}
          onOpenChange={(open) => {
            if (!open) setDetailId(null);
          }}
        />
      )}
    </div>
  );
}
