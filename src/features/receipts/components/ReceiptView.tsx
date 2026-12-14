"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import toast from "react-hot-toast";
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
import { useReceiptPendingCreate, type ReceiptRetryTarget } from "../hooks/useCreateReceipt";
import {
  parseReceiptTab,
  RECEIPT_DEFAULT_TAB,
  RECEIPT_TAB_PARAM,
  RECEIPTS_FILTROS_KEY,
  RECEIPTS_KEY,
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
import { RECEIPT_RECONCILIATION_PARAM } from "../utils/receiptReconciliationLink";
import { parsePositiveId } from "@/src/utils/parsePositiveId";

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
    // Los contadores y la lista que se abre se releen juntos: con solo uno al
    // día, el contador no coincidiría con el total de la tabla.
    void queryClient.invalidateQueries({ queryKey: RECEIPTS_RESUMEN_KEY });
    void queryClient.invalidateQueries({ queryKey: receiptsTabKey(next) });
  };

  const [isDialogOpen, setIsDialogOpen] = useState(false);
  // Lo elegido en el paso 1, solo para el subtítulo del diálogo (OC, OP o SM).
  const [selectedCandidate, setSelectedCandidate] = useState<ReceiptOrderCandidate | null>(null);
  /** Encuadre RFID con que se abrió esta vez (`?encuadre=`, EC-985); `null` = alta normal. */
  const [entryReconciliationId, setEntryReconciliationId] = useState<number | null>(null);
  // Al cerrar, el asistente se desmonta y vuelve a empezar sin selección. El
  // `?encuadre=` sale de la URL: recargar no vuelve a abrir el alta.
  const removeEntryParam = () => {
    const query = new URLSearchParams(window.location.search);
    if (!query.has(RECEIPT_RECONCILIATION_PARAM)) return;
    query.delete(RECEIPT_RECONCILIATION_PARAM);
    const search = query.toString();
    window.history.replaceState(null, "", search ? `${pathname}?${search}` : pathname);
  };
  const handleDialogOpenChange = (open: boolean) => {
    setIsDialogOpen(open);
    if (open) return;
    setSelectedCandidate(null);
    setEntryReconciliationId(null);
    removeEntryParam();
  };
  // La recepción sin respuesta vive aquí y no en el diálogo, que se desmonta al
  // cerrar: cerrarlo y volver a abrirlo no la borra (EC-1098). Si "Reintentar
  // envío" confirma que quedó registrada, cierra el diálogo.
  // El formulario montado se registra aquí: el rechazo de un reenvío solo se
  // reparte en él si es de la misma orden.
  const retryTargetRef = useRef<ReceiptRetryTarget | null>(null);
  const pendingCreate = useReceiptPendingCreate({
    onDone: () => handleDialogOpenChange(false),
    retryTargetRef,
  });

  // Ver el listado exige `R-WMS-RECEPCIONES` (ver `routePermissions`); dar de
  // alta exige además `C-WMS-RECEPCIONES`. `hasPermission` ya cortocircuita
  // para el rol "admin".
  const { data: session, status: sessionStatus } = useSession();
  const canCreate = hasPermission("C-WMS-RECEPCIONES", session?.user);

  // `?encuadre=<id>` (el aviso de encuadre aceptado, EC-985) abre Nueva
  // Recepción con ese encuadre, una vez por valor y solo con permiso de alta
  // (la sesión puede llegar después del primer render). Ajuste en render, no en
  // un efecto. Sin permiso, en cuanto se sabe (sesión cargada), el parámetro
  // sale de la URL con un aviso.
  const urlEntryId = parsePositiveId(searchParams.get(RECEIPT_RECONCILIATION_PARAM));
  const deniedEntry = sessionStatus !== "loading" && !canCreate && urlEntryId !== null;
  useEffect(() => {
    if (!deniedEntry) return;
    removeEntryParam();
    toast.error("No tienes permiso para registrar recepciones.", { id: "receipt-entry-no-permission" });
    // `removeEntryParam` solo lee la URL y `pathname`, que no cambia en esta vista.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deniedEntry]);
  const [handledEntryId, setHandledEntryId] = useState<number | null>(null);
  if (canCreate && urlEntryId !== null && urlEntryId !== handledEntryId) {
    setHandledEntryId(urlEntryId);
    setEntryReconciliationId(urlEntryId);
    setSelectedCandidate(null);
    setIsDialogOpen(true);
  }

  // Un solo diálogo de detalle para las tres pestañas. `open` va aparte del id
  // para que el contenido no se vacíe durante la animación de cierre.
  const [detailId, setDetailId] = useState<number | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  // El detalle se relee al abrirlo: sin esto se serviría de caché hasta el
  // `staleTime` global (15 min), desfasado de la fila. Mientras llega, se ve lo
  // que hubiera en caché (como en Envíos).
  const handleViewDetail = (receiptId: number) => {
    void queryClient.invalidateQueries({ queryKey: receiptDetailQueryKey(receiptId) });
    setDetailId(receiptId);
    setIsDetailOpen(true);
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
        // "Reintentar" y "Actualizar datos" lo vuelven a pedir; las tablas no
        // dependen de él.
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
                entryReconciliationId={entryReconciliationId}
                pendingCreate={pendingCreate}
                retryTargetRef={retryTargetRef}
              />
            </MainDialog>
          )
        }
      />
      <ReceiptDetailDialog receiptId={detailId} open={isDetailOpen} onOpenChange={setIsDetailOpen} />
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
      // Todo el prefijo y los detalles. Solo se pide lo que está en pantalla; las
      // otras pestañas quedan viejas y se piden al abrirlas.
      onRefetch={() =>
        Promise.all([
          queryClient.invalidateQueries({ queryKey: RECEIPTS_KEY }),
          queryClient.invalidateQueries({ queryKey: RECEIPT_DETAIL_QUERY_KEY }),
        ])
      }
      // "Reintentar" también recupera los contadores y las opciones, que pudieron
      // fallar con la lista.
      onErrorRetry={() => {
        table.tableProps.onErrorRetry();
        void queryClient.invalidateQueries({ queryKey: RECEIPTS_RESUMEN_KEY });
        void queryClient.invalidateQueries({ queryKey: RECEIPTS_FILTROS_KEY });
      }}
      getRowId={(receipt) => String(receipt.id)}
      searchPlaceholder="Pedido, remisión, factura, folio…"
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
