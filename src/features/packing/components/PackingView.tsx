"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { useQueryClient } from "@tanstack/react-query";
import { DataTable } from "@/src/components/DataTable";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { useListExport } from "@/src/hooks/useListExport";
import { hasPermission } from "@/src/utils/permissions";
import { PACKING_DETAIL_QUERY_KEY, packingDetailQueryKey } from "../constants/packingQueryKeys";
import { PACKINGS_KEY } from "../constants/packingsTable";
import { usePackingsKpis, usePackingsTable } from "../hooks/usePackingsTable";
import { PACKING_EXPORT_COLUMNS } from "../utils/packingExport";
import { getPackingColumns } from "./PackingColumns";
import { PackingDetailByIdDialog } from "./PackingDetailByIdDialog";
import { PackingForm } from "./PackingForm";
import { PackingStats } from "./PackingStats";

/**
 * Embarques en MODO SERVIDOR (nucleo-erp#1509): la lista ligera
 * (`?vista=lista`, sin `packing_detalle`) con búsqueda, orden y página resueltos
 * por el backend y guardados en la URL; la página la envuelve en `<Suspense>`.
 * Los KPIs (`kpis/`) son globales y no siguen la búsqueda.
 *
 * El detalle se abre desde el folio o "Ver Detalles" y se trae por id
 * (`PackingDetailByIdDialog`): la fila ligera no trae las líneas. Su estado vive
 * aquí, nunca en la celda.
 */
export function PackingView() {
  const table = usePackingsTable();
  const kpis = usePackingsKpis();
  const queryClient = useQueryClient();
  // Excel/PDF exportan TODO lo que cumple la búsqueda, no solo la página.
  const { exportCsv, exportPdf } = useListExport({
    getRows: table.fetchAllRows,
    columns: PACKING_EXPORT_COLUMNS,
    title: "Embarques",
    fileName: "embarques",
    summary: (rows) => `${rows.length} embarque${rows.length === 1 ? "" : "s"}`,
  });

  // `hasPermission` ya cortocircuita para el rol "admin".
  const { data: session } = useSession();
  const canCreate = hasPermission("C-WMS-PACKING", session?.user);

  const [detailId, setDetailId] = useState<number | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);

  const columns = getPackingColumns({
    // El detalle se relee al abrirlo: sin esto se serviría de caché hasta el
    // `staleTime` global (15 min), desfasado de la fila. Mientras llega, se ve
    // lo que hubiera en caché (como en `PickingView`).
    onViewDetail: (id) => {
      void queryClient.invalidateQueries({ queryKey: packingDetailQueryKey(id) });
      setDetailId(id);
      setIsDetailOpen(true);
    },
  });

  return (
    <div className="flex flex-col space-y-6">
      {/* `shrink-0`: solo la tabla de abajo llena el espacio disponible. */}
      <div className="shrink-0">
        <PackingStats
          kpis={kpis.data}
          isInitialError={kpis.isInitialError}
          isRetrying={kpis.isFetching}
          onRetry={() => void kpis.refetch()}
        />
      </div>

      {/* Alto FIJO: en una laptop la tabla no se encoge por los KPIs; la página
          hace scroll (los KPIs pueden quedar fuera de vista). */}
      <div className="h-[44rem] flex flex-col">
        <DataTable
          columns={columns}
          {...table.tableProps}
          // Invalida el PREFIJO (lista y KPIs) y los detalles. El diálogo sigue
          // montado con el último id: solo se relee en el acto si está abierto.
          onRefetch={() =>
            Promise.all([
              queryClient.invalidateQueries({ queryKey: PACKINGS_KEY }),
              queryClient.invalidateQueries({
                queryKey: PACKING_DETAIL_QUERY_KEY,
                refetchType: isDetailOpen ? "active" : "none",
              }),
            ])
          }
          getRowId={(row) => String(row.id)}
          searchPlaceholder="Buscar folio, surtido, pedido u operador..."
          // El cuerpo llena el contenedor de alto fijo de arriba.
          fillHeight
          emptyMessage="No hay embarques registrados."
          // Ver el listado exige `R-WMS-PACKING` (ver `routePermissions`); dar de
          // alta exige además `C-WMS-PACKING`.
          actionButton={
            <div className="flex items-center gap-2 shrink-0">
              <ListExportButtons
                subject="embarques"
                onExcel={() => void exportCsv()}
                onPdf={() => void exportPdf()}
              />
              {canCreate && <PackingForm />}
            </div>
          }
          errorTitle="Error al cargar los embarques"
          loadingAriaLabel="Cargando embarques"
        />
      </div>

      <PackingDetailByIdDialog orderId={detailId} open={isDetailOpen} onOpenChange={setIsDetailOpen} />
    </div>
  );
}
