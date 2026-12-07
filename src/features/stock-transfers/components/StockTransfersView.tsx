"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { useQueryClient } from "@tanstack/react-query";
import { DataTable } from "@/src/components/DataTable";
import { DocumentListFilters } from "@/src/components/DocumentListFilters";
import { hasPermission } from "@/src/utils/permissions";
import { TRANSFERENCIAS_KEY } from "../constants/stockTransfersTable";
import { useStockTransfersFiltros, useStockTransfersTable } from "../hooks/useStockTransfersTable";
import { StockTransferForm } from "./StockTransferForm";
import { getStockTransfersColumns } from "./StockTransfersColumns";
import { StockTransferDetailDialog } from "./StockTransferDetailDialog";

/**
 * Traspasos (Configuración, `?view=stock-transfers`) en MODO SERVIDOR
 * (EC-1039): `GET /wms/transferencias/?vista=lista` con filtros, búsqueda,
 * orden y página resueltos por el backend y guardados en la URL con el prefijo
 * `tr_`. Estatus y usuario se filtran en el encabezado; almacén y fechas en la
 * barra de arriba, con las opciones de `filtros/`.
 *
 * "Ver detalle" abre `StockTransferDetailDialog` (`GET /wms/transferencias/{id}/`).
 * El id abierto vive aquí, no en la celda: revertir una TR (EC-945) refresca la
 * lista y la fila puede cambiar de página.
 *
 * `DataTable` se monta SIEMPRE: la captura (`StockTransferForm`) sigue en su
 * toolbar durante la carga y el error de la lista.
 */
export function StockTransfersView() {
  const table = useStockTransfersTable();
  const queryClient = useQueryClient();
  const filtros = useStockTransfersFiltros();
  const { setFilter } = table;
  const { filters } = table.state;

  // Registrar un traspaso exige `C-CONFIGURACION` (esta vista se alcanza desde
  // /config, cuya lectura ya exige R-CONFIGURACION). `hasPermission` ya
  // cortocircuita para el rol "admin".
  const { data: session } = useSession();
  const canCreate = hasPermission("C-CONFIGURACION", session?.user);

  // La barra limpia SOLO sus filtros (como Facturación y Facturas de
  // proveedor): la búsqueda y los filtros de encabezado se quedan.
  const BAR_FILTERS = ["fecha_desde", "fecha_hasta", "almacen"] as const;
  const hasBarFilters = BAR_FILTERS.some((key) => filters[key] !== undefined);
  const clearBarFilters = () => BAR_FILTERS.forEach((key) => setFilter(key, undefined));

  // Montaje condicional: el diálogo —y con él su `useTransferenciaDetail`— no
  // existe hasta abrirlo, así que renderizar la tabla no pide ningún detalle.
  const [detailId, setDetailId] = useState<number | null>(null);
  const columns = getStockTransfersColumns({ onOpenDetail: setDetailId });

  return (
    <div className="space-y-3">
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
        hasActiveFilters={hasBarFilters}
        onClear={clearBarFilters}
      />
      <DataTable
        columns={columns}
        {...table.tableProps}
        // Invalida el PREFIJO: lista y catálogos de filtros se releen juntos.
        onRefetch={() => queryClient.invalidateQueries({ queryKey: TRANSFERENCIAS_KEY })}
        getRowId={(row) => String(row.id)}
        searchPlaceholder="Buscar folio, almacén, usuario u observaciones..."
        emptyMessage="No hay traspasos registrados."
        actionButton={canCreate ? <StockTransferForm /> : undefined}
        errorTitle="Error al cargar los traspasos"
        loadingAriaLabel="Cargando traspasos"
      />
      {detailId !== null && (
        <StockTransferDetailDialog
          transferId={detailId}
          open={true}
          onOpenChange={(open) => {
            if (!open) setDetailId(null);
          }}
        />
      )}
    </div>
  );
}
