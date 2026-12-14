"use client";

import { useEffect, useState, type MouseEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useQueryClient } from "@tanstack/react-query";
import { useDialogSession } from "@/src/hooks/useDialogSession";
import { useMutationLock } from "@/src/hooks/useMutationLock";
import { MainDialog } from "@/src/components/MainDialog";
import { Button } from "@/src/components/Button";
import { ConfirmDialog } from "@/src/components/ConfirmDialog";
import { BanIcon, CheckCircleIcon, ClipboardListIcon } from "@/src/components/Icons";
import { Loader } from "@/src/components/Loader";
import { ErrorState } from "@/src/components/ErrorState";
import { StatusBadge } from "@/src/components/StatusBadge";
import { CancellationInfo } from "@/src/components/CancellationInfo";
import {
  EmptyLines,
  InfoField,
  LineItemsTable,
  SectionTitle,
  textOrDash,
} from "@/src/components/DetailDialogPrimitives";
import { CancelReasonDialog } from "@/src/features/document-cancellation/components/CancelReasonDialog";
import { purchaseOrderDetailHref } from "@/src/features/purchase-orders/constants/purchaseOrderDetailOrigins";
import { productionOrderDetailPath } from "@/src/constants/workOrderRoutes";
import { formatExactQuantityValue, safeParseAmount } from "@/src/utils/formatCurrency";
import { formatShortDateTime } from "@/src/utils/formatDate";
import { hasPermission } from "@/src/utils/permissions";
import { canAccessRoute } from "@/src/utils/routeAccess";
import { useRfidReconciliationDetail, useRfidReconciliationFreshness } from "../hooks/useRfidReconciliationDetail";
import { useAcceptRfidReconciliation } from "../hooks/useAcceptRfidReconciliation";
import { useRfidReadQueue, type RfidReadQueue } from "../hooks/useRfidReadQueue";
import { rfidReadBatchMutationKey } from "../utils/rfidReadBatch";
import { rfidReconciliationCancelDialogContent } from "../utils/rfidReconciliationCancelAction";
import {
  RECEIPTS_PATH,
  RFID_RECONCILIATION_STATUS_CONFIG,
  RFID_RECONCILIATION_TIPO_ORIGEN_LABELS,
  RFID_RECONCILIATION_WRITE_PERMISSION,
  rfidReconciliationActions,
  rfidReconciliationInlineLabel,
  rfidReconciliationLabel,
  rfidReconciliationOriginFolio,
  receiptWithReconciliationHref,
} from "../constants/rfidReconciliations";
import { ReceiptDetailDialog } from "@/src/features/receipts/components/ReceiptDetailDialog";
import {
  getReceiptEstatusLabel,
  RECEIPT_STATUS_CONFIG,
} from "@/src/features/receipts/constants/receiptStatus";
import type { RfidReconciliationDetail } from "../interfaces/rfid-reconciliation.interface";
import { RfidReconciliationReads } from "./RfidReconciliationReads";
import { RfidReconciliationScanPanel } from "./RfidReconciliationScanPanel";
import {
  acceptAvailability,
  isCapturing,
  nextCaptureState,
  reconciliationBalance,
  showsScanPanel,
  type CaptureEvent,
} from "../utils/rfidReconciliationBalance";
import { refreshDetailAfterReads, refreshReadsFromEnd } from "../utils/rfidReconciliationCache";
import { ACTIONABLE_TEXT_CLASS } from "@/src/components/folioStyles";
import {
  isRetryableRfidReconciliationLoadError,
  RFID_RECONCILIATION_NOT_FOUND_MESSAGE,
  rfidReconciliationLoadErrorMessage,
} from "../utils/rfidReconciliationLoadError";

const acceptDescription = (data: RfidReconciliationDetail) =>
  `El ${rfidReconciliationInlineLabel(data)} quedará aceptado y ya no se podrán leer más etiquetas. No mueve inventario ni crea la recepción: esa se registra después en Nueva Recepción.`;

const leaveDescription = (pending: number) =>
  pending === 0
    ? "Ya se enviaron todas las lecturas. Puedes cerrar."
    : `${pending === 1 ? "Queda 1 lectura" : `Quedan ${pending} lecturas`} sin confirmar. Si cierras, lo que no se ha enviado se descarta; lo que ya se está enviando puede quedar registrado.`;

interface RfidReconciliationDetailDialogProps {
  /** Id del encuadre; `null` mantiene la consulta apagada. */
  reconciliationId: number | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Detalle de un encuadre RFID (EC-961), por id: lo abren el listado, el alta
 * (recién creado, para leer etiquetas) y la bitácora (`encuadre_rfid`). Lee
 * `GET .../{id}/?sin_lecturas=1` (cabecera y resumen); las lecturas se piden
 * aparte, por bloques (`RfidReconciliationReads`).
 *
 * Con `C-WMS-RECEPCIONES`: leer con la antena y "Aceptar" mientras está PENDIENTE;
 * "Cancelar" en PENDIENTE y ACEPTADO sin recepción. Aceptar no crea la
 * recepción: el aviso de aceptado abre Nueva Recepción con este encuadre
 * ligado, su orden y su almacén (EC-985), y una vez ligado muestra la recepción.
 *
 * Las lecturas van por tandas (`useRfidReadQueue`, EC-999) y cada una refresca
 * el detalle. "Aceptar" espera a que la lectura con la antena esté en pausa, no
 * quede nada por enviar y los totales sean los de después del último envío
 * (`acceptAvailability`); la confirmación los muestra en vivo. Pausar la lectura
 * o cerrar el detalle relee el listado una vez, sin envíos en vuelo. Cerrarlo
 * (o salir por uno de sus enlaces) con lecturas por enviar pide confirmación;
 * recargar o cerrar la pestaña, la del navegador.
 *
 * Cada apertura monta un contenido nuevo: la cola y la lectura son de esa
 * apertura.
 */
export function RfidReconciliationDetailDialog({
  reconciliationId,
  open,
  onOpenChange,
}: RfidReconciliationDetailDialogProps) {
  const session = useDialogSession(open, reconciliationId);
  return (
    <DetailDialogSession key={session.id} id={session.snapshot ?? 0} open={open} onOpenChange={onOpenChange} />
  );
}

/** A dónde se va al salir: `null` = solo se cierra el detalle. */
interface LeaveRequest {
  href: string | null;
}

function DetailDialogSession({
  id,
  open,
  onOpenChange,
}: {
  id: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const { data, isLoading, isFetching, isInitialError, isNotFound, error, refetch } =
    useRfidReconciliationDetail(id);
  const freshness = useRfidReconciliationFreshness(id);
  const { data: session } = useSession();
  const canWrite = hasPermission(RFID_RECONCILIATION_WRITE_PERMISSION, session?.user);
  const [isCancelOpen, setIsCancelOpen] = useState(false);
  const [isAcceptOpen, setIsAcceptOpen] = useState(false);
  const [captureOn, setCaptureOn] = useState(false);
  const [isPolling, setIsPolling] = useState(false);
  const [leaveRequest, setLeaveRequest] = useState<LeaveRequest | null>(null);
  const queue = useRfidReadQueue(id, open);
  const reading = isCapturing(captureOn, queue.status);
  // También un envío de antes de cerrar y reabrir este encuadre.
  const isSending = useMutationLock(rfidReadBatchMutationKey(id)).isRunning;
  const accept = useAcceptRfidReconciliation(id);
  const queryClient = useQueryClient();
  // Lo que nombra "Cancelar", tal como estaba al abrirlo.
  const cancelSession = useDialogSession(isCancelOpen, data);

  // Encender, pausar, abrir "Cancelar" o cerrar el detalle (`nextCaptureState`):
  // todo menos encender apaga la lectura. La cola relee el listado cuando ya no
  // hay nada en vuelo.
  const applyCapture = (event: CaptureEvent) => {
    const next = nextCaptureState(reading, event);
    setCaptureOn(next.reading);
    if (next.refreshList) queue.requestListRefresh();
  };
  const handleReadingChange = (next: boolean) => applyCapture(next ? "start" : "pause");
  const close = () => {
    applyCapture("dialog-closed");
    onOpenChange(false);
  };
  const handleOpenChange = (next: boolean) => {
    if (next) onOpenChange(true);
    else if (queue.pending > 0) setLeaveRequest({ href: null });
    else close();
  };
  // Salir por un enlace también cierra el detalle (no si abre otra pestaña).
  const handleNavigate = (event: MouseEvent<HTMLAnchorElement>, href: string) => {
    const opensElsewhere = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
    if (queue.pending === 0 || opensElsewhere) return;
    event.preventDefault();
    setLeaveRequest({ href });
  };
  const confirmLeave = () => {
    close();
    if (leaveRequest?.href) router.push(leaveRequest.href);
  };
  // Recargar o cerrar la pestaña perdería lo que falta por enviar, que vive solo
  // en memoria. El botón "atrás" no dispara `beforeunload`, y el App Router no
  // ofrece cómo confirmarlo. Solo con el detalle abierto: al cerrarlo ya se
  // confirmó descartarlas y la cola conserva su última cuenta.
  const hasPendingReads = open && queue.pending > 0;
  useEffect(() => {
    if (!hasPendingReads) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Navegadores que aún exigen `returnValue` para mostrar el aviso.
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [hasPendingReads]);
  const refreshTotals = () => {
    refreshDetailAfterReads(queryClient, id);
    void refreshReadsFromEnd(queryClient, id);
  };
  const openCancel = () => {
    // Sin lecturas contra el encuadre que se va a cancelar.
    applyCapture("cancel-opened");
    setIsCancelOpen(true);
  };

  const actions = data ? rfidReconciliationActions(data.estatus, data.recepcion) : null;
  const acceptState = data
    ? acceptAvailability({
        estatus: data.estatus,
        reading,
        pending: queue.pending,
        queueStatus: queue.status,
        busy: isPolling || isSending,
        freshness,
      })
    : null;
  const headerAction =
    data && actions && !isNotFound && canWrite && (actions.canAccept || actions.canCancel) ? (
      <div className="flex flex-wrap items-center justify-end gap-2">
        {actions.canAccept && acceptState?.reason && (
          <span role="status" className="text-[11px] text-slate-500 dark:text-slate-400">
            {acceptState.reason}
          </span>
        )}
        {actions.canAccept && acceptState?.canRefresh && (
          <Button
            variant="secondary"
            onClick={refreshTotals}
            className="px-3! py-1.5! text-xs!"
          >
            Actualizar totales
          </Button>
        )}
        {actions.canAccept && (
          <Button
            variant="primary"
            onClick={() => setIsAcceptOpen(true)}
            disabled={accept.isPending || !acceptState?.allowed}
            className="px-3! py-1.5! text-xs!"
          >
            <CheckCircleIcon className="w-4 h-4" aria-hidden="true" />
            Aceptar
          </Button>
        )}
        {actions.canCancel && (
          <Button
            variant="secondary"
            onClick={openCancel}
            disabled={accept.isPending}
            className="px-3! py-1.5! text-xs! text-rose-600! dark:text-rose-400!"
          >
            <BanIcon className="w-4 h-4" aria-hidden="true" />
            Cancelar
          </Button>
        )}
      </div>
    ) : null;

  return (
    <MainDialog
      open={open}
      onOpenChange={handleOpenChange}
      maxWidth="920px"
      showCloseButton={true}
      headerAction={headerAction}
      title={
        <div className={`flex items-center gap-2.5 ${headerAction ? "" : "pr-8"}`}>
          <ClipboardListIcon className="w-5 h-5 text-sky-500 shrink-0" aria-hidden="true" />
          <div>
            <p className="text-base font-semibold leading-tight text-slate-800 dark:text-slate-100">Encuadre RFID</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono font-normal mt-0.5">
              {data ? rfidReconciliationLabel(data) : isInitialError || isNotFound ? "Error al cargar" : "Cargando…"}
            </p>
          </div>
        </div>
      }
    >
      {/* Sin datos ni error, no solo con `isLoading`: un reintento sin
          conexión deja la consulta en pausa (pendiente, sin pedir) y el
          cuerpo quedaría vacío. */}
      {!data && !isInitialError && !isNotFound && <Loader title="Cargando el encuadre..." className="py-16" />}
      {isNotFound && (
        <ErrorState title="Error al cargar el encuadre" message={RFID_RECONCILIATION_NOT_FOUND_MESSAGE} />
      )}
      {isInitialError && (
        <div className="space-y-3">
          <ErrorState
            title="Error al cargar el encuadre"
            message={rfidReconciliationLoadErrorMessage(error, id)}
          />
          {/* Con el mismo criterio que el `retry` de la consulta: un 4xx
              (salvo 408 y 429) daría la misma respuesta. */}
          {isRetryableRfidReconciliationLoadError(error) && (
            <div className="flex justify-end">
              <Button variant="secondary" onClick={() => void refetch()} disabled={isFetching}>
                Reintentar
              </Button>
            </div>
          )}
        </div>
      )}

      {!isLoading && data && !isNotFound && (
        <ReconciliationBody
          data={data}
          canWrite={canWrite}
          queue={queue}
          reading={reading}
          onReadingChange={handleReadingChange}
          isPolling={isPolling}
          onPollingChange={setIsPolling}
          onNavigate={handleNavigate}
        />
      )}

      {/* Los diálogos se montan con el permiso, aparte de sus botones, para que
          cierren con su animación cuando el botón desaparece. */}
      {canWrite && data && (
        // Con los datos vigentes, no con los de cuando se abrió: si cambian, la
        // confirmación los muestra, y si dejan de estar al día no deja aceptar.
        <ConfirmDialog
          open={isAcceptOpen}
          onOpenChange={setIsAcceptOpen}
          title="Aceptar encuadre"
          description={acceptDescription(data)}
          confirmText={accept.isPending ? "Aceptando…" : "Aceptar encuadre"}
          confirmColor="blue"
          closeOnConfirm={false}
          busy={accept.isPending}
          confirmDisabled={!acceptState?.allowed}
          onConfirm={() => accept.mutate(undefined, { onSettled: () => setIsAcceptOpen(false) })}
        >
          <AcceptMismatchNote data={data} />
          {acceptState?.reason && (
            <p role="status" className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              {acceptState.reason}
            </p>
          )}
        </ConfirmDialog>
      )}
      {canWrite && cancelSession.snapshot && (
        <CancelReasonDialog
          key={cancelSession.id}
          content={rfidReconciliationCancelDialogContent(cancelSession.snapshot)}
          open={isCancelOpen}
          onOpenChange={setIsCancelOpen}
        />
      )}
      <ConfirmDialog
        open={leaveRequest !== null}
        onOpenChange={(next) => {
          if (!next) setLeaveRequest(null);
        }}
        title="Hay lecturas por enviar"
        description={leaveDescription(queue.pending)}
        confirmText="Cerrar de todos modos"
        cancelText="Seguir aquí"
        onConfirm={confirmLeave}
      />
    </MainDialog>
  );
}

/**
 * Aviso de la confirmación cuando el encuadre no cuadra: algún renglón con
 * diferencia o lecturas sin asignar (no `completo`, que no descarta lo leído de
 * más ni lo sin asignar).
 */
function AcceptMismatchNote({ data }: { data: RfidReconciliationDetail }) {
  const balance = reconciliationBalance(data.resumen);
  if (balance.cuadra) return null;
  const renglones = balance.renglonesConDiferencia;
  return (
    <p
      role="note"
      className="rounded-lg bg-amber-50 dark:bg-amber-900/20 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"
    >
      Lo leído no coincide con lo esperado: {formatExactQuantityValue(balance.leido)} asignadas de{" "}
      {formatExactQuantityValue(balance.esperado)} esperadas
      {renglones > 0 && `, ${renglones} ${renglones === 1 ? "renglón" : "renglones"} con diferencia`}
      {balance.sinAsignar > 0 && `, ${formatExactQuantityValue(balance.sinAsignar)} sin asignar`}. Puedes aceptarlo
      de todos modos.
    </p>
  );
}

interface ReconciliationBodyProps {
  data: RfidReconciliationDetail;
  canWrite: boolean;
  queue: RfidReadQueue;
  reading: boolean;
  onReadingChange: (reading: boolean) => void;
  isPolling: boolean;
  onPollingChange: (polling: boolean) => void;
  onNavigate: (event: MouseEvent<HTMLAnchorElement>, href: string) => void;
}

function ReconciliationBody({
  data,
  canWrite,
  queue,
  reading,
  onReadingChange,
  isPolling,
  onPollingChange,
  onNavigate,
}: ReconciliationBodyProps) {
  const { data: session } = useSession();
  const originFolio = rfidReconciliationOriginFolio(data);
  const originHref =
    data.tipo_origen === "OC" && data.orden_compra
      ? purchaseOrderDetailHref(data.orden_compra)
      : data.tipo_origen === "OP" && data.op
        ? productionOrderDetailPath(data.op)
        : null;
  const canOpenOrigin = originHref !== null && canAccessRoute(originHref.split("?")[0], session?.user);
  const canScan = rfidReconciliationActions(data.estatus).canScan;
  const resumen = data.resumen;
  // Desde los renglones: lo sin asignar no cuenta como leído (va aparte).
  const balance = reconciliationBalance(resumen);

  return (
    <div className="space-y-5">
      {data.estatus === "CANCELADO" && (
        <CancellationInfo
          title="Encuadre cancelado"
          motivo={data.motivo_cancelacion}
          fecha={data.fecha_cancelacion}
          canceladoPor={data.cancelado_por_nombre}
        />
      )}

      {data.estatus === "ACEPTADO" && <AcceptedNotice data={data} onNavigate={onNavigate} />}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3 px-4 py-3 rounded-xl bg-slate-50 dark:bg-white/5 text-xs">
        <InfoField label="Estatus">
          <StatusBadge status={data.estatus} config={RFID_RECONCILIATION_STATUS_CONFIG} />
        </InfoField>
        <InfoField label={RFID_RECONCILIATION_TIPO_ORIGEN_LABELS[data.tipo_origen] ?? "Origen"}>
          {originHref && originFolio && canOpenOrigin ? (
            <Link
              href={originHref}
              onClick={(event) => onNavigate(event, originHref)}
              title="Ver orden"
              className={`font-mono ${ACTIONABLE_TEXT_CLASS}`}
            >
              {originFolio}
            </Link>
          ) : (
            <span className="font-mono">{textOrDash(originFolio)}</span>
          )}
        </InfoField>
        <InfoField label="Proveedor">{textOrDash(data.proveedor_nombre)}</InfoField>
        <InfoField label="Almacén">{textOrDash(data.almacen_nombre)}</InfoField>
        <InfoField label="Fecha">
          <span className="tabular-nums">{formatShortDateTime(data.fecha_recepcion ?? data.created_at)}</span>
        </InfoField>
        <InfoField label="Remisión">
          <span className="font-mono">{textOrDash(data.remision)}</span>
        </InfoField>
        <InfoField label="Factura de referencia">
          <span className="font-mono">{textOrDash(data.factura_referencia)}</span>
        </InfoField>
        <InfoField label="Serie">
          <span className="font-mono">{textOrDash(data.serie_codigo)}</span>
        </InfoField>
        {data.observaciones?.trim() && (
          <InfoField label="Observaciones" className="col-span-2 sm:col-span-4">
            <span className="whitespace-pre-line wrap-break-word">{data.observaciones}</span>
          </InfoField>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <TotalTile label="Esperado" value={balance.esperado} />
        <TotalTile label="Leído asignado" value={balance.leido} tone={balance.cuadra ? "ok" : undefined} />
        <TotalTile label="Sin asignar" value={balance.sinAsignar} tone={balance.sinAsignar > 0 ? "warn" : undefined} />
        <TotalTile label="Diferencia" value={balance.diferencia} tone={balance.cuadra ? "ok" : "warn"} />
      </div>

      {canWrite && showsScanPanel(canScan, queue) && (
        <RfidReconciliationScanPanel
          queue={queue}
          canScan={canScan}
          leidoAsignado={balance.leido}
          esperado={balance.esperado}
          reading={reading}
          onReadingChange={onReadingChange}
          onPollingChange={onPollingChange}
          documento={rfidReconciliationLabel(data)}
        />
      )}

      <div>
        <SectionTitle>Esperado contra leído</SectionTitle>
        {resumen.detalle.length === 0 ? (
          <EmptyLines>La orden ya no tiene renglones por recibir.</EmptyLines>
        ) : (
          <LineItemsTable
            head={
              <>
                <th className="px-3 py-2 font-medium">Producto</th>
                <th className="px-3 py-2 font-medium">SKU</th>
                <th className="px-3 py-2 font-medium">Talla</th>
                <th className="px-3 py-2 font-medium text-right">Ordenado</th>
                <th className="px-3 py-2 font-medium text-right">Ya recibido</th>
                <th className="px-3 py-2 font-medium text-right">Esperado</th>
                <th className="px-3 py-2 font-medium text-right">Leído</th>
                <th className="px-3 py-2 font-medium text-right">Diferencia</th>
              </>
            }
          >
            {resumen.detalle.map((line) => {
              const diff = safeParseAmount(line.diferencia);
              return (
                <tr key={line.detalle_id}>
                  <td className="px-3 py-2 text-slate-700 dark:text-slate-200">{textOrDash(line.producto_nombre)}</td>
                  <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300">{textOrDash(line.producto_variante_sku)}</td>
                  <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{textOrDash(line.producto_variante_talla)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatExactQuantityValue(line.ordenado)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{formatExactQuantityValue(line.ya_recibido)}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-semibold">{formatExactQuantityValue(line.esperado)}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-semibold">{formatExactQuantityValue(line.leido)}</td>
                  <td
                    className={`px-3 py-2 text-right tabular-nums font-semibold ${
                      diff === 0 ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"
                    }`}
                  >
                    {formatExactQuantityValue(line.diferencia)}
                  </td>
                </tr>
              );
            })}
          </LineItemsTable>
        )}
      </div>

      <RfidReconciliationReads
        reconciliationId={data.id}
        total={safeParseAmount(resumen.total_leido)}
        created={queue.created}
        posts={queue.posts}
        settled={!reading && !isPolling && queue.pending === 0}
      />
    </div>
  );
}

function TotalTile({ label, value, tone }: { label: string; value: number; tone?: "ok" | "warn" }) {
  const color =
    tone === "ok"
      ? "text-emerald-600 dark:text-emerald-400"
      : tone === "warn"
        ? "text-amber-600 dark:text-amber-400"
        : "text-slate-800 dark:text-white";
  return (
    <div className="rounded-xl border border-slate-200 dark:border-white/10 px-3 py-2">
      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</p>
      <p className={`text-lg font-semibold tabular-nums ${color}`}>{formatExactQuantityValue(value)}</p>
    </div>
  );
}

/**
 * Aviso de encuadre aceptado: quién y cuándo, y el siguiente paso (EC-985).
 * Sin recepción, "Registrar recepción" abre Nueva Recepción con este encuadre
 * ligado, su orden y su almacén (`?encuadre=`); sin permiso de alta solo lleva
 * a Recepciones. Ligado, muestra la recepción (folio y estatus), que abre su
 * detalle.
 */
function AcceptedNotice({ data, onNavigate }: Pick<ReconciliationBodyProps, "data" | "onNavigate">) {
  const { data: session } = useSession();
  const canOpenReceipts = canAccessRoute(RECEIPTS_PATH, session?.user);
  const canCreateReceipt = canOpenReceipts && hasPermission(RFID_RECONCILIATION_WRITE_PERMISSION, session?.user);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const folio = rfidReconciliationOriginFolio(data) ?? "la orden";
  const almacen = data.almacen_nombre?.trim() || "el almacén del encuadre";
  const receiptHref = receiptWithReconciliationHref(data.id);
  const linkedReceipt = data.recepcion;
  // La recepción con que se abrió su detalle: cancelarla libera el encuadre
  // (`recepcion` vuelve a null) y el detalle debe seguir abierto con su estado.
  const receiptSession = useDialogSession(receiptOpen, linkedReceipt);
  return (
    <section
      aria-label="Encuadre aceptado"
      className="rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-4 py-3 space-y-2"
    >
      <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
        Encuadre aceptado
      </h3>
      {linkedReceipt !== null ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-700 dark:text-slate-200">
          <span>Se recibió con la recepción</span>
          {canOpenReceipts ? (
            <button
              type="button"
              title="Ver detalle"
              onClick={() => setReceiptOpen(true)}
              className={`font-mono font-semibold ${ACTIONABLE_TEXT_CLASS}`}
            >
              {data.recepcion_folio?.trim() || `#${linkedReceipt}`}
            </button>
          ) : (
            <span className="font-mono font-semibold">{data.recepcion_folio?.trim() || `#${linkedReceipt}`}</span>
          )}
          {data.recepcion_estatus !== null && (
            <StatusBadge status={getReceiptEstatusLabel(data.recepcion_estatus)} config={RECEIPT_STATUS_CONFIG} />
          )}
        </div>
      ) : (
        <p className="text-sm text-slate-700 dark:text-slate-200">
          El conteo quedó validado, pero todavía no entra nada al inventario. Registra la recepción de{" "}
          <b className="font-mono">{folio}</b> en <b>{almacen}</b> desde Nueva Recepción.
        </p>
      )}
      <dl className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
        <div className="flex gap-1.5">
          <dt className="text-slate-500 dark:text-slate-400">Fecha:</dt>
          <dd>{formatShortDateTime(data.fecha_aceptacion)}</dd>
        </div>
        <div className="flex gap-1.5">
          <dt className="text-slate-500 dark:text-slate-400">Aceptó:</dt>
          <dd>{data.aceptado_por_nombre?.trim() || "—"}</dd>
        </div>
      </dl>
      {linkedReceipt === null && canOpenReceipts && (
        <Link
          href={canCreateReceipt ? receiptHref : RECEIPTS_PATH}
          onClick={(event) => onNavigate(event, canCreateReceipt ? receiptHref : RECEIPTS_PATH)}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 dark:text-emerald-300 hover:underline"
        >
          {canCreateReceipt ? "Registrar recepción con este encuadre" : "Ir a Recepciones"}
        </Link>
      )}
      {receiptSession.snapshot !== null && canOpenReceipts && (
        <ReceiptDetailDialog
          key={receiptSession.id}
          receiptId={receiptSession.snapshot}
          open={receiptOpen}
          onOpenChange={setReceiptOpen}
        />
      )}
    </section>
  );
}
