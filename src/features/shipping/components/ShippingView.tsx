"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { useQueryClient } from "@tanstack/react-query";
import { DataTable } from "@/src/components/DataTable";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { SegmentedControl } from "@/src/components/SegmentedControl";
import { useListExport } from "@/src/hooks/useListExport";
import { hasPermission } from "@/src/utils/permissions";
import { SHIPMENT_DETAIL_QUERY_KEY, SHIPMENTS_KEY, shipmentDetailQueryKey } from "../constants/shipmentQueryKeys";
import { useShipmentsTable } from "../hooks/useShipmentsTable";
import type { ShipmentEstado } from "../interfaces/shipping.interface";
import { SHIPPING_EXPORT_COLUMNS, shippingExportSummary } from "../utils/shippingExport";
import { getShipmentColumns } from "./ShippingColumns";
import { ShippingDetailDialog } from "./ShippingDetailDialog";
import { ShippingForm } from "./ShippingForm";

type EstadoFilter = ShipmentEstado | "TODOS";

/** Filtro `?estado=` del listado; "Todos" va sin parámetro. */
const ESTADO_OPTIONS: { value: EstadoFilter; label: string }[] = [
  { value: "TODOS", label: "Todos" },
  { value: "ACTIVO", label: "Activos" },
  { value: "CANCELADO", label: "Cancelados" },
];

/**
 * Envíos en MODO SERVIDOR (nucleo-erp#1509): la lista ligera (`?vista=lista`,
 * sin `despacho_detalle`) con filtros, búsqueda, orden y página resueltos por el
 * backend y guardados en la URL; la página la envuelve en `<Suspense>`. El
 * estado (Todos / Activos / Cancelados) es un filtro más de la tabla, con su
 * control en el toolbar.
 *
 * El detalle se abre desde el folio del embarque y se trae por id
 * (`ShippingDetailDialog`): la fila ligera no trae las líneas. Su estado vive
 * aquí, nunca en la celda.
 */
export function ShippingView() {
  const table = useShipmentsTable();
  const queryClient = useQueryClient();
  // Excel/PDF exportan TODO lo que cumple los filtros vigentes, no solo la página.
  const { exportCsv, exportPdf } = useListExport({
    getRows: table.fetchAllRows,
    columns: SHIPPING_EXPORT_COLUMNS,
    title: "Envíos",
    fileName: "envios",
    summary: shippingExportSummary,
  });

  // `hasPermission` ya cortocircuita para el rol "admin".
  const { data: session } = useSession();
  const canCreate = hasPermission("C-WMS-ENVIO", session?.user);

  const [detailId, setDetailId] = useState<number | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);

  const columns = getShipmentColumns({
    // El detalle se relee al abrirlo: sin esto se serviría de caché hasta el
    // `staleTime` global (15 min), desfasado de la fila. Mientras llega, se ve
    // lo que hubiera en caché (como en `PickingView`).
    onOpenDetail: (id) => {
      void queryClient.invalidateQueries({ queryKey: shipmentDetailQueryKey(id) });
      setDetailId(id);
      setIsDetailOpen(true);
    },
  });

  return (
    <div className="h-full flex flex-col min-h-0">
      <DataTable
        columns={columns}
        {...table.tableProps}
        // Invalida el PREFIJO (lista y opciones de los filtros) y los detalles;
        // uno cerrado está apagado y solo queda viejo (`useShipmentDetail`).
        onRefetch={() =>
          Promise.all([
            queryClient.invalidateQueries({ queryKey: SHIPMENTS_KEY }),
            queryClient.invalidateQueries({ queryKey: SHIPMENT_DETAIL_QUERY_KEY }),
          ])
        }
        getRowId={(row) => String(row.id)}
        searchPlaceholder="Buscar embarque, pedido, cliente, guía, paquetería o chofer..."
        // El cuerpo llena el contenedor de altura acotada que da `wms/shipping/page.tsx`.
        fillHeight
        emptyMessage="No hay envíos registrados."
        // Ver el listado exige `R-WMS-ENVIO`; dar de alta exige además `C-WMS-ENVIO`.
        actionButton={
          <div className="flex items-center gap-2 shrink-0">
            <SegmentedControl
              options={ESTADO_OPTIONS}
              value={table.state.filters.estado ?? "TODOS"}
              onChange={(value) => table.setFilter("estado", value === "TODOS" ? undefined : value)}
              className="[&>button]:px-3! [&>button]:py-1.5!"
            />
            <ListExportButtons subject="envíos" onExcel={() => void exportCsv()} onPdf={() => void exportPdf()} />
            {canCreate && <ShippingForm />}
          </div>
        }
        errorTitle="Error al cargar los envíos"
        loadingAriaLabel="Cargando envíos"
      />

      <ShippingDetailDialog shipmentId={detailId} open={isDetailOpen} onOpenChange={setIsDetailOpen} />
    </div>
  );
}
