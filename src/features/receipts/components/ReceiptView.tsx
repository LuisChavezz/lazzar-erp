"use client";

import { useState, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useQueryClient } from "@tanstack/react-query";
import { DataTable } from "@/src/components/DataTable";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { useListExport } from "@/src/hooks/useListExport";
import { ListTabs } from "@/src/components/ListTabs";
import { MainDialog } from "@/src/components/MainDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { Button } from "@/src/components/Button";
import { ReceiptStepManager } from "./ReceiptStepManager";
import {
  parseReceiptTab,
  RECEIPT_DEFAULT_TAB,
  RECEIPT_TAB_PARAM,
  RECEIPTS_FILTROS_KEY,
  RECEIPTS_RESUMEN_KEY,
  receiptsTabKey,
  type ReceiptTab,
} from "../constants/receiptsTables";
import { RECEIPT_DETAIL_QUERY_KEY, receiptDetailQueryKey } from "../hooks/useReceiptDetail";
import { useReceiptsResumen, useReceiptsTable } from "../hooks/useReceiptsTable";
import { getReceiptColumns } from "./ReceiptColumns";
import { ReceiptDetailDialog } from "./ReceiptDetailDialog";
import { RECEIPT_EXPORT_COLUMNS } from "../utils/receiptExport";
import { hasPermission } from "@/src/utils/permissions";
import { receiptFlowSubtitle } from "../utils/receiptCandidates";
import type { ReceiptOrderCandidate } from "../interfaces/receipt-onboarding.interface";

const EMPTY_MESSAGE: Record<ReceiptTab, string> = {
  pendientes: "No hay recepciones pendientes.",
  completas: "Aún no hay recepciones completas.",
  canceladas: "No hay recepciones canceladas.",
};

/**
 * Recepciones de WMS (`/wms/receipts`, EC-991): pestañas Pendientes, Completas
 * y Canceladas, las tres en MODO SERVIDOR sobre `GET /compras/recepciones/`.
 *
 * - La pestaña activa va en `?tab=` ("Pendientes" cuando falta) y cada tabla
 *   guarda su estado en la URL con su prefijo (`pe_`, `co_`, `ca_`): por eso la
 *   página envuelve la vista en `<Suspense>`.
 * - Solo se monta la tabla de la pestaña activa. Los contadores salen de
 *   `resumen/` (sin filtros), que no depende de qué pestaña está montada.
 * - El estado de los diálogos (alta y detalle) vive aquí y no en la tabla, que
 *   se remonta al cambiar de pestaña.
 */
export function ReceiptView() {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const tab = parseReceiptTab(searchParams.get(RECEIPT_TAB_PARAM));
  const resumen = useReceiptsResumen();

  // Conserva el estado de las otras tablas (sus claves llevan prefijo). Compara
  // contra el valor CRUDO de la URL: un `?tab=` inválido se lee como
  // "Pendientes", y elegir "Pendientes" lo quita.
  const setTab = (next: ReceiptTab) => {
    const query = new URLSearchParams(window.location.search);
    const raw = query.get(RECEIPT_TAB_PARAM);
    if (next === RECEIPT_DEFAULT_TAB ? raw === null : raw === next) return;
    if (next === RECEIPT_DEFAULT_TAB) query.delete(RECEIPT_TAB_PARAM);
    else query.set(RECEIPT_TAB_PARAM, next);
    const search = query.toString();
    window.history.replaceState(null, "", search ? `${pathname}?${search}` : pathname);
  };

  const [isDialogOpen, setIsDialogOpen] = useState(false);
  // Lo elegido en el paso 1, solo para el subtítulo del diálogo (OC, OP o SM).
  const [selectedCandidate, setSelectedCandidate] = useState<ReceiptOrderCandidate | null>(null);
  // Al cerrar, el asistente se desmonta y vuelve a empezar sin selección.
  const handleDialogOpenChange = (open: boolean) => {
    setIsDialogOpen(open);
    if (!open) setSelectedCandidate(null);
  };

  // Ver el listado exige `R-WMS-RECEPCIONES` (ver `routePermissions`); dar de
  // alta exige además `C-WMS-RECEPCIONES`. `hasPermission` ya cortocircuita
  // para el rol "admin".
  const { data: session } = useSession();
  const canCreate = hasPermission("C-WMS-RECEPCIONES", session?.user);

  // Un solo diálogo de detalle para las tres pestañas.
  const [detailId, setDetailId] = useState<number | null>(null);
  // El detalle se relee al abrirlo: sin esto se serviría de caché hasta el
  // `staleTime` global (15 min), desfasado de la fila. Mientras llega, se ve lo
  // que hubiera en caché (como en Envíos).
  const handleViewDetail = (receiptId: number) => {
    void queryClient.invalidateQueries({ queryKey: receiptDetailQueryKey(receiptId) });
    setDetailId(receiptId);
  };

  return (
    <div className="h-full flex flex-col min-h-0">
      {/* ── KPIs — pending implementation ─────────────────────────────── */}

      <ListTabs
        ariaLabel="Recepciones por estado"
        value={tab}
        onChange={setTab}
        isReady={resumen.hasLoaded}
        // `resumen/` falló sin haber cargado nunca: "—" en vez de "…" eterno.
        // "Actualizar datos" lo vuelve a pedir; las tablas no dependen de él.
        isUnavailable={resumen.isInitialError}
        tabs={[
          { key: "pendientes", label: "Pendientes", count: resumen.data?.pendientes ?? 0 },
          { key: "completas", label: "Completas", count: resumen.data?.completas ?? 0 },
          { key: "canceladas", label: "Canceladas", count: resumen.data?.canceladas ?? 0 },
        ]}
      />
      <div className="h-2 shrink-0" />
      <ReceiptsTable
        key={tab}
        tab={tab}
        onViewDetail={handleViewDetail}
        createAction={
          canCreate && (
            <MainDialog
              title={
                <DialogHeader
                  title="Nueva Recepción"
                  subtitle={receiptFlowSubtitle(selectedCandidate)}
                  statusColor="sky"
                />
              }
              open={isDialogOpen}
              onOpenChange={handleDialogOpenChange}
              maxWidth="640px"
              showCloseButton={true}
              trigger={
                <Button variant="primary" rounded="full" onClick={() => setIsDialogOpen(true)}>
                  + Nueva Recepción
                </Button>
              }
            >
              <ReceiptStepManager
                onClose={() => handleDialogOpenChange(false)}
                onSelectionChange={setSelectedCandidate}
              />
            </MainDialog>
          )
        }
      />
      <ReceiptDetailDialog
        receiptId={detailId}
        open={detailId !== null}
        onOpenChange={(open) => {
          if (!open) setDetailId(null);
        }}
      />
    </div>
  );
}

/**
 * Tabla de una pestaña. Se monta SIEMPRE: su cuerpo alterna carga, error y
 * filas, y su toolbar (con "Nueva Recepción") sigue disponible. `fillHeight`:
 * el cuerpo llena el contenedor de altura acotada de `wms/receipts/page.tsx`.
 */
function ReceiptsTable({
  tab,
  onViewDetail,
  createAction,
}: {
  tab: ReceiptTab;
  onViewDetail: (receiptId: number) => void;
  createAction: ReactNode;
}) {
  const table = useReceiptsTable(tab);
  const queryClient = useQueryClient();
  const columns = getReceiptColumns({ tab, onViewDetail });

  // Excel/PDF: TODO lo que cumple los filtros, la búsqueda y el orden vigentes
  // de la pestaña, no solo la página visible.
  const { exportCsv, exportPdf } = useListExport({
    getRows: table.fetchAllRows,
    columns: RECEIPT_EXPORT_COLUMNS,
    title: "Recepciones",
    fileName: "recepciones",
    summary: (rows) => `${rows.length} recepci${rows.length === 1 ? "ón" : "ones"}`,
  });

  return (
    <DataTable
      columns={columns}
      {...table.tableProps}
      // La lista de esta pestaña, los contadores, las opciones de los filtros y
      // los detalles; no las otras pestañas ni la lista completa de Calidad.
      onRefetch={() =>
        Promise.all([
          queryClient.invalidateQueries({ queryKey: receiptsTabKey(tab) }),
          queryClient.invalidateQueries({ queryKey: RECEIPTS_RESUMEN_KEY }),
          queryClient.invalidateQueries({ queryKey: RECEIPTS_FILTROS_KEY }),
          queryClient.invalidateQueries({ queryKey: RECEIPT_DETAIL_QUERY_KEY }),
        ])
      }
      getRowId={(receipt) => String(receipt.id)}
      searchPlaceholder="Buscar recepción, pedido, OC, OP, SM, proveedor, remisión o factura..."
      fillHeight
      emptyMessage={EMPTY_MESSAGE[tab]}
      errorTitle="Error al cargar recepciones"
      loadingAriaLabel="Cargando recepciones"
      actionButton={
        <div className="flex items-center gap-2 shrink-0">
          <ListExportButtons
            subject="recepciones"
            onExcel={() => void exportCsv()}
            onPdf={() => void exportPdf()}
          />
          {createAction}
        </div>
      }
    />
  );
}
