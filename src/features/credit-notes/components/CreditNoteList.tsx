"use client";

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { useSession } from "next-auth/react";
import { DataTable, type DataTableHandle } from "@/src/components/DataTable";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { DocumentListFilters } from "@/src/components/DocumentListFilters";
import { ConfirmDialog } from "@/src/components/ConfirmDialog";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import { useDialogSession } from "@/src/hooks/useDialogSession";
import { useListExport } from "@/src/hooks/useListExport";
import { useUrlFilters } from "@/src/hooks/useUrlFilters";
import { buildDistinctFilterOptions } from "@/src/utils/columnFilterOptions";
import { listErrorMessage } from "@/src/utils/listErrorMessage";
import { urlFiltersMatch } from "@/src/utils/urlFiltersMatch";
import { getFinanceWriteState, guardFinanceWrite } from "@/src/utils/financeWrite";
import {
  TOTAL_CERO_MESSAGE,
  totalEsAcreditable,
} from "../schemas/credit-note.schema";
import { CREDIT_NOTES_TABLE } from "../constants/creditNotesTable";
import { getCreditNoteBreakdownBlockReason } from "../utils/creditNoteBreakdown";
import type { NotaCreditoListRow } from "../interfaces/credit-note.interface";
import { CREDIT_NOTE_EXPORT_COLUMNS } from "../utils/creditNoteExport";
import { getClienteLabel, getNotaLabel } from "../utils/creditNoteLabels";
import { getCreditNoteColumns, getCreditNoteHeaderFilters } from "./CreditNoteColumns";
import { CreditNoteRowActionsProvider } from "../hooks/useCreditNoteRowActions";
import { CreditNoteDetailDialog } from "./CreditNoteDetailDialog";
import { CreditNoteCreateDialog } from "./CreditNoteCreateDialog";
import { CreditNoteCancelDialog } from "./CreditNoteCancelDialog";
import { CancelledCreditNoteCfdiCancelDialog } from "./CancelledCreditNoteCfdiCancelDialog";
import { useRowActionLock } from "@/src/hooks/useRowActionLock";
import { usePendingRecordIds } from "@/src/hooks/usePendingRecordIds";
import { useCreditNoteDialogNota } from "../hooks/useCreditNoteDialogNota";
import { useNotasCredito } from "../hooks/useNotasCredito";
import { useNotaCreditoPendingCreate } from "../hooks/useCreateNotaCredito";
import {
  emitirNotaCreditoMutationKey,
  useEmitirNotaCredito,
} from "../hooks/useEmitirNotaCredito";
import {
  deleteNotaCreditoMutationKey,
  useDeleteNotaCredito,
} from "../hooks/useDeleteNotaCredito";
import { useInvoiceRetrieveFresh } from "@/src/features/invoicing/hooks/useInvoiceRetrieveFresh";
import {
  CREDIT_NOTE_EMIT_PERMISSION_REASON,
  CREDIT_NOTE_EMIT_STAMP_WARNING,
  CREDIT_NOTE_WRITE_PERMISSION_REASON,
  getCreditNoteCancelBlockReason,
  getInvoiceEmitPrecheckReason,
  getInvoiceUnstampedEmitWarning,
} from "../utils/creditNoteStamping";

const ROWS_LOADING = "Espera a que termine de cargar el filtro.";
const OPTIONS_ERROR = "No se pudieron cargar las opciones. Usa «Actualizar datos».";

/**
 * Listado de notas de crédito, con el formato de Facturación (`InvoiceList`).
 * Fechas de emisión, cliente y vendedor filtran en el SERVIDOR y viven en la URL
 * (`CREDIT_NOTES_TABLE`; la página envuelve la lista en `<Suspense>`). La
 * búsqueda, el orden, la página y los filtros de encabezado (estatus y CFDI) son
 * de la tabla, en memoria: el endpoint no pagina.
 */
export default function CreditNoteList() {
  const { filters, setFilter, hasActiveFilters, clearFilters } =
    useUrlFilters(CREDIT_NOTES_TABLE);
  const {
    notasCredito,
    dataUpdatedAt,
    hasLoaded,
    isLoading,
    isFetching,
    isPlaceholderData,
    isInitialError,
    error,
    refetch,
  } = useNotasCredito(filters);
  // El listado COMPLETO (sin filtros, la misma consulta de arriba). De él salen
  // las opciones de los filtros, que así no se reducen al filtrar.
  const {
    notasCredito: allNotas,
    isLoading: isLoadingOptions,
    isFetching: isFetchingAll,
    isInitialError: isErrorOptions,
    refetch: refetchAll,
  } = useNotasCredito();
  const optionsError = isErrorOptions ? OPTIONS_ERROR : undefined;
  // Sin filtros, la lista completa es la misma consulta: basta con `refetch`.
  // Con filtros, "Actualizar datos" también la relee (de ella salen las opciones
  // y lo que se ve al limpiar los filtros). "Reintentar" solo si nunca cargó.
  const refresh = () => {
    void refetch();
    if (hasActiveFilters) void refetchAll();
  };
  const retry = () => {
    void refetch();
    if (isErrorOptions && hasActiveFilters) void refetchAll();
  };
  // `mutateAsync` y no `mutate`: el candado se libera sobre la PROMESA de cada
  // llamada (ver `useRowActionLock`). Los callbacks que se pasan a `mutate` solo
  // corren para la ÚLTIMA llamada del observer, así que con dos notas en vuelo el
  // `onSettled` de la primera se perdería y su candado no se soltaría nunca.
  // (La emisión se declara más abajo, tras el estado que su `onRejectedToDraft`
  // escribe.)
  const { data: session, status: sessionStatus } = useSession();
  // Toda escritura de notas exige `E-FIN-FACTURAS` (`getFinanceWriteState`).
  const write = getFinanceWriteState(session?.user, sessionStatus);
  const { canWrite } = write;
  const queryClient = useQueryClient();
  const { mutateAsync: deleteNotaAsync } = useDeleteNotaCredito();

  const [isFormOpen, setIsFormOpen] = useState(false);
  // El alta pendiente (EC-1110) vive aquí, fuera del diálogo: cerrarlo y volver
  // a abrirlo no pierde su `Idempotency-Key` ni su cuerpo.
  const pendingCreate = useNotaCreditoPendingCreate({ onDone: () => setIsFormOpen(false) });
  // Estado de TODOS los diálogos en la vista, no en la celda de acciones: una
  // celda se desmonta al ordenar, filtrar o paginar, y las tres mutaciones
  // cambian el `estatus` —que es justo el filtro de la tabla—, así que con el
  // filtro "Borrador" activo la fila abandona la tabla en cuanto la mutación
  // optimista corre y un diálogo montado en la celda se cerraría solo a media
  // confirmación.
  const [openDetailId, setOpenDetailId] = useState<number | null>(null);
  /**
   * Motivo del último rechazo de Facturama al emitir un borrador, y de qué nota.
   * Cuando el backend reporta la nota de vuelta en `Borrador`
   * (`getEmitRejectedDraftDetail`), se abre su detalle con el motivo y "Emitir"
   * para reintentar. Vive aquí, junto a `openDetailId`, por la misma razón que
   * el resto de los diálogos: sobrevive al refetch y a cualquier filtro.
   */
  const [emitRejection, setEmitRejection] = useState<{ id: number; message: string } | null>(
    null,
  );
  // Si Facturama rechaza y la nota vuelve a borrador, se abre su detalle con el
  // motivo y "Emitir" a la mano. Va como opción del hook (no en el `.catch` de
  // cada llamada) para que el error se normalice una sola vez, en su `onError`.
  const { mutateAsync: emitirNotaAsync } = useEmitirNotaCredito({
    onRejectedToDraft: (id, detail) => {
      setEmitRejection({ id, message: detail });
      setOpenDetailId(id);
    },
  });
  const [emitTargetId, setEmitTargetId] = useState<number | null>(null);
  const [cancelTargetId, setCancelTargetId] = useState<number | null>(null);
  // "Cancelar CFDI ante el SAT" de una nota ya `Cancelada` (nucleo-erp#1885).
  const [cancelCfdiTargetId, setCancelCfdiTargetId] = useState<number | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<number | null>(null);

  // La nota del diálogo abierto (detalle, emisión, cancelación o cancelación del
  // CFDI; la emisión se abre también desde el detalle de la MISMA nota). Su
  // estado sale de `["credit-note-detail", id]`; la fila solo la abre al instante.
  const dialogId = openDetailId ?? emitTargetId ?? cancelTargetId ?? cancelCfdiTargetId;
  const { nota: dialogNota, isGone } = useCreditNoteDialogNota(dialogId, {
    row: notasCredito.find((nota) => nota.id === dialogId),
    updatedAt: dataUpdatedAt,
  });
  /** La nota del diálogo abierto o, si no es esa, su fila. */
  const findNota = (id: number) =>
    dialogNota?.id === id ? dialogNota : notasCredito.find((nota) => nota.id === id);
  /** Etiqueta legible de una nota: su folio si lo tiene, si no el `#id`. */
  const etiqueta = (id: number | null) =>
    id === null ? "" : getNotaLabel(findNota(id) ?? { id, folio: null });

  // Cómo se llama la nota en cada confirmación, fijo desde que se abre. En el
  // borrado, además, la fila sale de la caché en cuanto se confirma.
  //
  // La emisión no toma su copia en la pasada de render en que se ABRE:
  // `useDialogRecord` ajusta su estado en render, así que esa pasada (que React
  // descarta y repite) aún trae la nota de la apertura anterior, con el folio de
  // entonces. Se toma en la pasada siguiente, ya con la de esta apertura.
  const [settledDialogId, setSettledDialogId] = useState(dialogId);
  if (settledDialogId !== dialogId) setSettledDialogId(dialogId);
  const dialogSettled = settledDialogId === dialogId;
  const cancelCfdiNota = cancelCfdiTargetId === null ? undefined : findNota(cancelCfdiTargetId);
  const emitSession = useDialogSession(
    emitTargetId !== null && settledDialogId === dialogId,
    etiqueta(emitTargetId),
  );
  const deleteSession = useDialogSession(deleteTargetId !== null, etiqueta(deleteTargetId));

  /** Cierra los diálogos de una nota que ya no existe. */
  const closeDialogsOf = (id: number) => {
    const clear = (current: number | null) => (current === id ? null : current);
    setOpenDetailId(clear);
    setEmitTargetId(clear);
    setCancelTargetId(clear);
    setCancelCfdiTargetId(clear);
    setEmitRejection((current) => (current?.id === id ? null : current));
  };
  // Los diálogos solo se cierran solos si el servidor confirma que la nota ya no
  // existe: un `404` de su lectura (aquí) o su borrado (abajo). Que las listas no
  // la traigan no lo dice. Se ajusta en RENDER (estado derivado) y no en un
  // efecto, que dispararía `react-hooks/set-state-in-effect`.
  const [goneNota, setGoneNota] = useState<{ label: string } | null>(null);
  if (isGone && dialogId !== null) {
    setGoneNota({ label: etiqueta(dialogId) });
    closeDialogsOf(dialogId);
  }
  // Se dice por qué se cerró, y la fila sale de las listas.
  useEffect(() => {
    if (!goneNota) return;
    toast.error(`La nota ${goneNota.label} ya no existe o no tienes acceso a ella.`, {
      id: "credit-note-gone",
    });
    void queryClient.invalidateQueries({ queryKey: ["credit-notes"] });
  }, [goneNota, queryClient]);

  // Un candado POR ACCIÓN, cada uno con las notas que tiene en vuelo (ver
  // `useRowActionLock`). Emitir MUEVE el saldo de la cuenta por cobrar: dos
  // peticiones simultáneas sobre la misma nota lo aplicarían dos veces, porque
  // el backend decide comparando contra el estatus anterior, que ambas leerían
  // igual. Cancelar tiene el candado por nota de su mutación
  // (`useCancelNotaCredito`, `cancelNotaCreditoMutationKey`).
  //
  // El `isPending` de la mutación no sirve de guarda —solo se ve tras un
  // re-render, y los dos clics de un doble clic llegan antes; verificado en el
  // navegador, donde esa guarda dejó pasar un segundo POST—; la ref sí.
  const emitLock = useRowActionLock();
  // El borrado necesita el suyo desde que su diálogo sobrevive a la desaparición
  // optimista de la fila: un DELETE repetido responde 404 y pintaría un error
  // justo después de un borrado que sí funcionó.
  const deleteLock = useRowActionLock();
  // El "en vuelo" de cada acción también se lee de la `MutationCache`, que
  // sobrevive a un remontaje de la vista (el candado de fila no): pinta la
  // confirmación ocupada (`guardClose(..., extraBusy)`).
  const emittingIds = usePendingRecordIds(emitirNotaCreditoMutationKey);
  const deletingIds = usePendingRecordIds(deleteNotaCreditoMutationKey);

  const handleViewDetail = (id: number) => setOpenDetailId(id);
  const closeDetail = () => {
    setOpenDetailId(null);
    setEmitRejection(null);
  };

  /**
   * Emitir un borrador ya guardado — el ÚNICO camino de emisión que no pasa por
   * el esquema del formulario (el alta con `estatus: "Emitida"` sí lo hace).
   *
   * Por eso la regla de "nada que acreditar" se repite aquí, con la MISMA
   * condición y el MISMO mensaje (`totalEsAcreditable` / `TOTAL_CERO_MESSAGE`):
   * `total` arranca en "0.00" y guardar un borrador sin tocarlo es legítimo, así
   * que un borrador en cero llega perfectamente a esta acción. El backend lo
   * aceptaría con un 200 y marcaría la nota `Emitida` sin mover un centavo de la
   * cuenta por cobrar, y como no hay UI para editar un borrador, el documento
   * solo podría cancelarse o borrarse después.
   *
   * Se corta ANTES de abrir la confirmación —no hay nada que confirmar— y el
   * PATCH nunca sale.
   */
  const handleEmitir = (id: number) => {
    // El menú y el detalle ya lo muestran deshabilitado; se repite aquí por si
    // la sesión cambió entre pintarlos y seleccionar.
    if (!guardFinanceWrite(write, CREDIT_NOTE_EMIT_PERMISSION_REASON)) return;
    const nota = findNota(id);
    if (nota && !totalEsAcreditable(nota.total)) {
      toast.error(TOTAL_CERO_MESSAGE);
      return;
    }
    // El menú y el detalle ya lo deshabilitan; se repite por si la fila cambió.
    const breakdownReason = nota ? getCreditNoteBreakdownBlockReason(nota) : null;
    if (breakdownReason) {
      toast.error(breakdownReason);
      return;
    }
    setEmitTargetId(id);
  };
  // El menú ya deshabilita "Cancelar nota" con el timbrado pendiente; se repite
  // aquí por si la fila cambió entre pintar el menú y seleccionar. Una nota
  // timbrada sí se cancela: el diálogo pide el motivo SAT (nucleo-erp#1885).
  const handleCancel = (id: number) => {
    if (!guardFinanceWrite(write, CREDIT_NOTE_WRITE_PERMISSION_REASON)) return;
    const nota = findNota(id);
    const blockReason = nota ? getCreditNoteCancelBlockReason(nota) : null;
    if (blockReason) {
      toast.error(blockReason);
      return;
    }
    setCancelTargetId(id);
  };
  // Lo mismo para "Cancelar CFDI ante el SAT" de una nota ya cancelada.
  const handleCancelCfdi = (id: number) => {
    if (!guardFinanceWrite(write, CREDIT_NOTE_WRITE_PERMISSION_REASON)) return;
    const nota = findNota(id);
    const blockReason = nota ? getCreditNoteCancelBlockReason(nota) : null;
    if (blockReason) {
      toast.error(blockReason);
      return;
    }
    setCancelCfdiTargetId(id);
  };
  const handleDelete = (id: number) => {
    if (!guardFinanceWrite(write, CREDIT_NOTE_WRITE_PERMISSION_REASON)) return;
    setDeleteTargetId(id);
  };

  /**
   * Una acción del menú de FILA, que no procede mientras se ven las filas del
   * filtro anterior. `rowsInert` no basta: un menú ya abierto vive en un portal.
   * No envuelve los manejadores mismos: "Emitir" del detalle sí procede.
   */
  const fromRow = (action: (id: number) => void) => (id: number) => {
    if (isPlaceholderData) toast.error(ROWS_LOADING, { id: "credit-note-rows-loading" });
    else action(id);
  };
  // Callbacks del menú de fila: llegan por contexto, no por las columnas (ver
  // `createRowActionsContext`). Las opciones de los filtros de encabezado se
  // arman con el listado completo.
  const rowActions = {
    onViewDetail: fromRow(handleViewDetail),
    onEmitir: fromRow(handleEmitir),
    onCancel: fromRow(handleCancel),
    onCancelCfdi: fromRow(handleCancelCfdi),
    onDelete: fromRow(handleDelete),
    write,
  };
  const columns = withHeaderFilters(
    getCreditNoteColumns(),
    allNotas,
    getCreditNoteHeaderFilters(),
  );

  // Excel/PDF: EXACTAMENTE las filas que deja ver la tabla (filtros, búsqueda y
  // orden), y solo si son las del filtro vigente. `hasLoaded` es `false` en la
  // carga, en el error y mientras se ven las filas del filtro anterior; la URL
  // se revisa aparte porque cambia un instante antes que este render.
  const tableRef = useRef<DataTableHandle<NotaCreditoListRow>>(null);
  const { exportCsv, exportPdf } = useListExport({
    getRows: () => {
      if (!hasLoaded || !urlFiltersMatch(CREDIT_NOTES_TABLE, filters, window.location.search)) {
        throw new Error("Las notas de crédito aún se están actualizando. Intenta de nuevo.");
      }
      return tableRef.current?.getFilteredRows() ?? [];
    },
    columns: CREDIT_NOTE_EXPORT_COLUMNS,
    title: "Notas de crédito",
    brand: "ERP LAZZAR · Finanzas",
    fileName: "notas-credito",
    summary: (rows) => `${rows.length} nota${rows.length === 1 ? "" : "s"} de crédito`,
  });

  const detailNota = openDetailId === null ? undefined : dialogNota;

  // Factura de la nota a emitir, FRESCA mientras su confirmación está abierta,
  // solo para AVISAR si aún no está timbrada (no bloquea: fuera de la empresa de
  // Facturama las facturas nunca tienen UUID). Eliminada o con timbrado pendiente
  // no se avisa aquí: el precheck de `useEmitirNotaCredito` la detiene con su
  // motivo exacto.
  const emitTargetNota = emitTargetId === null ? undefined : dialogNota;
  const { data: emitTargetInvoice } = useInvoiceRetrieveFresh(emitTargetNota?.factura ?? null);
  const emitUnstampedWarning =
    emitTargetInvoice && getInvoiceEmitPrecheckReason(null, emitTargetInvoice) === null
      ? getInvoiceUnstampedEmitWarning(emitTargetInvoice)
      : null;

  // `DataTable` se monta SIEMPRE: recibe `isLoading`/`isError` y alterna solo su
  // cuerpo, de modo que el toolbar —búsqueda, refrescar, columnas y el botón
  // "+ Nueva nota"— sigue disponible durante la carga, ante un error y mientras
  // carga un filtro nuevo. En este último caso solo se bloquean las FILAS
  // (`rowsInert`), que son las del filtro anterior, y la exportación.
  return (
    <CreditNoteRowActionsProvider value={rowActions}>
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
          options: buildDistinctFilterOptions(allNotas, (r) => r.cliente, getClienteLabel),
          isLoading: isLoadingOptions,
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
            allNotas,
            (r) => r.vendedor,
            (r) => r.vendedor_nombre,
          ),
          isLoading: isLoadingOptions,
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
          data={notasCredito}
          // Las del filtro anterior ya no se actualizan: no se actúa sobre ellas.
          rowsInert={isPlaceholderData}
          paginationResetKey={JSON.stringify(filters)}
          emptyMessage={
            hasActiveFilters
              ? "No hay notas de crédito con estos filtros."
              : "No hay notas de crédito registradas."
          }
          searchPlaceholder="Buscar folio, factura, cliente, vendedor, motivo o CFDI..."
          fillHeight
          onRefetch={refresh}
          // La primera carga de un filtro ya la indican las filas atenuadas: no
          // desactiva "Actualizar datos".
          isRefetching={(isFetching && !isPlaceholderData) || isFetchingAll}
          isLoading={isLoading}
          isError={isInitialError}
          errorTitle="Error al cargar las notas de crédito"
          errorMessage={listErrorMessage(error, "No se pudo cargar la información.")}
          onErrorRetry={retry}
          loadingAriaLabel="Cargando notas de crédito"
          getRowId={(row) => String(row.id)}
          // Sin permiso de escritura no hay alta: el botón se oculta.
          actionButton={
            <div className="flex items-center gap-2 shrink-0">
              <ListExportButtons
                subject="notas de crédito"
                disabled={!hasLoaded}
                onExcel={() => void exportCsv()}
                onPdf={() => void exportPdf()}
              />
              {canWrite && (
                <CreditNoteCreateDialog
                  open={isFormOpen}
                  onOpenChange={setIsFormOpen}
                  pendingCreate={pendingCreate}
                />
              )}
            </div>
          }
        />
      </div>

      {detailNota && (
        <CreditNoteDetailDialog
          nota={detailNota}
          open={true}
          onOpenChange={(open) => {
            if (!open) closeDetail();
          }}
          emitRejection={emitRejection?.id === detailNota.id ? emitRejection.message : null}
          onEmitir={() => handleEmitir(detailNota.id)}
          isEmitting={emitLock.isPending(detailNota.id) || emittingIds.includes(detailNota.id)}
        />
      )}

      {emitTargetId !== null && (
        <ConfirmDialog
          open={true}
          // En vuelo queda abierta y bloqueada (`guardClose`): Volver, X y Esc
          // no la cierran; la cierra el resultado de la petición.
          {...emitLock.guardClose(
            emitTargetId,
            () => setEmitTargetId(null),
            emittingIds.includes(emitTargetId),
          )}
          title="Emitir Nota de Crédito"
          description={`¿Deseas emitir la nota ${emitSession.snapshot}? Su total se descontará del saldo por cobrar de la factura ligada y podrá marcarla como pagada. Después de emitirla ya no podrá eliminarse. ${CREDIT_NOTE_EMIT_STAMP_WARNING}${emitUnstampedWarning ? ` ${emitUnstampedWarning}` : ""}`}
          confirmText={
            emitLock.isPending(emitTargetId) || emittingIds.includes(emitTargetId)
              ? "Emitiendo..."
              : "Emitir nota"
          }
          cancelText="Volver"
          // `closeOnConfirm={false}`: por defecto el diálogo se cierra al instante
          // y la etiqueta de "Emitiendo..." nunca alcanzaría a pintarse (está
          // documentado en el prop). El cierre llega cuando la petición y su
          // refetch terminaron.
          closeOnConfirm={false}
          // Guarda de reenvío: con `closeOnConfirm={false}` el diálogo sigue
          // montado durante todo el viaje, y `busy` deshabilita su botón solo
          // desde el render siguiente; el candado de fila corta el segundo clic
          // del mismo tick. Dos emisiones de la misma nota descontarían su
          // total DOS VECES del saldo de la cuenta por cobrar, porque el
          // backend decide si aplicar el crédito comparando contra el estatus
          // anterior, que ambas peticiones leerían como `Borrador`.
          onConfirm={() => {
            const id = emitTargetId;
            if (!emitLock.acquire(id)) return;
            emitirNotaAsync({ id, label: emitSession.snapshot })
              .then(() => {
                setEmitRejection((current) => (current?.id === id ? null : current));
              })
              // El hook ya avisó del error con su toast (y abrió el detalle si la
              // nota volvió a borrador); aquí solo se evita el rechazo no manejado.
              .catch(() => {})
              .finally(() => {
                emitLock.release(id);
                // Solo se cierra SU diálogo: si mientras tanto el usuario abrió
                // el de otra nota, ese no se toca.
                setEmitTargetId((current) => (current === id ? null : current));
              });
          }}
          confirmColor="amber"
        />
      )}

      {/* Cancelar con el motivo obligatorio (EC-950) y, con un CFDI vigente, el
          motivo SAT (nucleo-erp#1885). El candado contra el doble envío es la
          mutación por nota del hook: dos cancelaciones de una nota EMITIDA
          devolverían su importe dos veces a la cuenta por cobrar. Como la
          emisión, toma su copia en la pasada siguiente a la que se abre
          (`dialogSettled`), ya con la nota de esta apertura. Sin la nota en
          ninguna lista ni en caché, solo con su id y su folio: el precheck lee
          la fresca y, si tiene un CFDI vigente, pide confirmar de nuevo. */}
      <CreditNoteCancelDialog
        nota={
          cancelTargetId === null
            ? null
            : (findNota(cancelTargetId) ?? { id: cancelTargetId, folio: null })
        }
        open={cancelTargetId !== null && dialogSettled}
        onOpenChange={(open) => {
          if (!open) setCancelTargetId(null);
        }}
      />

      {/* "Cancelar CFDI ante el SAT" de una nota ya cancelada: mismo endpoint y
          mismo candado por nota; solo se ofrece con la nota a la mano. */}
      <CancelledCreditNoteCfdiCancelDialog
        nota={cancelCfdiNota ?? null}
        open={cancelCfdiNota !== undefined && dialogSettled}
        onOpenChange={(open) => {
          if (!open) setCancelCfdiTargetId(null);
        }}
      />

      {deleteTargetId !== null && (
        <ConfirmDialog
          open={true}
          // En vuelo queda abierta y bloqueada (`guardClose`).
          {...deleteLock.guardClose(
            deleteTargetId,
            () => setDeleteTargetId(null),
            deletingIds.includes(deleteTargetId),
          )}
          title="Eliminar Borrador"
          // El borrado del backend es FÍSICO, no baja lógica: se dice sin rodeos.
          // Solo se ofrece sobre borradores, que nunca tocaron ningún saldo.
          description={`¿Deseas eliminar el borrador ${deleteSession.snapshot}? Se borrará de forma PERMANENTE y no podrá recuperarse. Si prefieres conservar el rastro del documento, cancélalo en vez de eliminarlo.`}
          confirmText={
            deleteLock.isPending(deleteTargetId) || deletingIds.includes(deleteTargetId)
              ? "Eliminando..."
              : "Eliminar permanentemente"
          }
          cancelText="Volver"
          closeOnConfirm={false}
          onConfirm={() => {
            const id = deleteTargetId;
            if (!deleteLock.acquire(id)) return;
            deleteNotaAsync(id)
              .then(() => closeDialogsOf(id))
              .catch(() => {})
              .finally(() => {
                deleteLock.release(id);
                setDeleteTargetId((current) => (current === id ? null : current));
              });
          }}
          confirmColor="red"
        />
      )}
    </div>
    </CreditNoteRowActionsProvider>
  );
}
