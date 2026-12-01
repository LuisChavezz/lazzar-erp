"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CancelReasonDialogFor } from "@/src/features/document-cancellation/components/CancelReasonDialog";
import { creditNoteCancelDialogContent } from "../utils/creditNoteCancelAction";
import toast from "react-hot-toast";
import { useSession } from "next-auth/react";
import { DataTable, type DataTableHandle } from "@/src/components/DataTable";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { DocumentListFilters } from "@/src/components/DocumentListFilters";
import { Button } from "@/src/components/Button";
import { MainDialog } from "@/src/components/MainDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { ConfirmDialog } from "@/src/components/ConfirmDialog";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import { useListExport } from "@/src/hooks/useListExport";
import { useUrlFilters } from "@/src/hooks/useUrlFilters";
import { buildDistinctFilterOptions } from "@/src/utils/columnFilterOptions";
import { listErrorMessage } from "@/src/utils/listErrorMessage";
import { urlFiltersMatch } from "@/src/utils/urlFiltersMatch";
import { getFinanceWriteState, guardFinanceWrite } from "@/src/utils/financeWrite";
import { DIALOG_WIDTH_SECTIONED_FORM } from "@/src/constants/dialogWidths";
import { NotaCreditoIcon } from "@/src/components/Icons";
import {
  TOTAL_CERO_MESSAGE,
  totalEsAcreditable,
} from "../schemas/credit-note.schema";
import { CREDIT_NOTES_TABLE } from "../constants/creditNotesTable";
import type { NotaCreditoListRow } from "../interfaces/credit-note.interface";
import { CREDIT_NOTE_EXPORT_COLUMNS } from "../utils/creditNoteExport";
import { getClienteLabel } from "../utils/creditNoteLabels";
import { getCreditNoteColumns, getCreditNoteHeaderFilters } from "./CreditNoteColumns";
import { CreditNoteRowActionsProvider } from "../hooks/useCreditNoteRowActions";
import { CreditNoteDetailDialog } from "./CreditNoteDetailDialog";
import CreditNoteForm from "./CreditNoteForm";
import { useRowActionLock } from "@/src/hooks/useRowActionLock";
import { usePendingRecordIds } from "@/src/hooks/usePendingRecordIds";
import { useNotasCredito } from "../hooks/useNotasCredito";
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
    hasLoaded,
    isLoading,
    isFetching,
    isPlaceholderData,
    isInitialError,
    error,
    refetch,
  } = useNotasCredito(filters);
  // El listado COMPLETO (sin filtros, la misma consulta de arriba). De él salen
  // las opciones de los filtros, que así no se reducen al filtrar, y las notas
  // de los diálogos que el filtro vigente no trae (`findNota`).
  const {
    notasCredito: allNotas,
    hasLoaded: hasLoadedAll,
    isLoading: isLoadingOptions,
    isInitialError: isErrorOptions,
    refetch: refetchAll,
  } = useNotasCredito();
  const optionsError = isErrorOptions ? OPTIONS_ERROR : undefined;
  // "Actualizar datos" y "Reintentar" recuperan también el listado completo si
  // nunca cargó. Sin filtros es la misma consulta: basta con `refetch`.
  const refresh = () => {
    void refetch();
    if (isErrorOptions && hasActiveFilters) void refetchAll();
  };
  /**
   * Una nota de las listas: primero la filtrada, que es la que refresca
   * "Actualizar datos", y luego la completa, que la conserva si el filtro cambia
   * o falla con un diálogo abierto.
   */
  const findListedNota = (id: number): NotaCreditoListRow | undefined =>
    notasCredito.find((nota) => nota.id === id) ?? allNotas.find((nota) => nota.id === id);
  /**
   * La nota con la que se abrió el último diálogo, como estaba al abrirlo. Es el
   * último recurso de `findNota`: si la lista completa no cargó (o es vieja) y el
   * filtro vigente no trae la nota, el diálogo abierto conserva sus datos.
   */
  const [openedNota, setOpenedNota] = useState<NotaCreditoListRow | null>(null);
  const findNota = (id: number): NotaCreditoListRow | undefined =>
    findListedNota(id) ?? (openedNota?.id === id ? openedNota : undefined);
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
  // Candado del envío del alta (ver `useCreditNoteForm`): se toma al enviar,
  // ANTES de la validación, y se lee en el `onOpenChange` del diálogo, así que
  // no se cierra (X, Cerrar, Esc) desde el primer frame. El alta emitida mueve
  // el saldo de la CxC; cerrar a medias escondería su resultado.
  const formSubmitLockRef = useRef(false);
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
   * el resto de los diálogos: el detalle se resuelve con `findNota`, así que
   * sobrevive al refetch y a cualquier filtro.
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
  /**
   * El borrado guarda un OBJETO, no solo el id, a diferencia de las otras dos
   * confirmaciones.
   *
   * Su mutación es optimista y el borrado es FÍSICO: `onMutate` quita la fila del
   * caché en cuanto se confirma. Un diálogo que dependiera del renglón —para su
   * etiqueta o para seguir montado— se quedaría sin datos y desaparecería a media
   * mutación, sin alcanzar a pintar "Eliminando..." y sin nada que mostrar si el
   * DELETE falla y el optimista revierte. Emitir y cancelar no tienen el problema
   * porque ahí el renglón sobrevive, solo cambia de estatus.
   *
   * Se captura al ABRIR lo único que el diálogo necesita, igual que
   * `PaymentList` arma su `cancelTargetLabel` sin volver a consultar la lista.
   */
  const [deleteTarget, setDeleteTarget] = useState<{
    id: number;
    etiqueta: string;
  } | null>(null);

  // Un candado POR ACCIÓN, cada uno con las notas que tiene en vuelo (ver
  // `useRowActionLock`). Emitir MUEVE el saldo de la cuenta por cobrar: dos
  // peticiones simultáneas sobre la misma nota lo aplicarían dos veces, porque
  // el backend decide comparando contra el estatus anterior, que ambas leerían
  // igual. Cancelar tiene el candado por nota de `CancelReasonDialog`
  // (`creditNoteCancelDialogContent`).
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

  /** Etiqueta legible de una nota: su folio si lo tiene, si no el `#id`. */
  const etiqueta = (id: number) => findNota(id)?.folio || `#${id}`;

  const handleViewDetail = (id: number) => {
    setOpenedNota(findNota(id) ?? null);
    setOpenDetailId(id);
  };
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
    setOpenedNota(nota ?? null);
    setEmitTargetId(id);
  };
  // El menú ya deshabilita "Cancelar nota" con CFDI timbrado o pendiente; se
  // repite aquí por si la fila cambió entre pintar el menú y seleccionar.
  const handleCancel = (id: number) => {
    if (!guardFinanceWrite(write, CREDIT_NOTE_WRITE_PERMISSION_REASON)) return;
    const nota = findNota(id);
    const blockReason = nota ? getCreditNoteCancelBlockReason(nota) : null;
    if (blockReason) {
      toast.error(blockReason);
      return;
    }
    setOpenedNota(nota ?? null);
    setCancelTargetId(id);
  };
  const handleDelete = (id: number) => {
    if (!guardFinanceWrite(write, CREDIT_NOTE_WRITE_PERMISSION_REASON)) return;
    setDeleteTarget({ id, etiqueta: etiqueta(id) });
  };

  // Callbacks del menú de fila: llegan por contexto, no por las columnas (ver
  // `createRowActionsContext`). Las opciones de los filtros de encabezado se
  // arman con el listado completo.
  const rowActions = {
    onViewDetail: handleViewDetail,
    onEmitir: handleEmitir,
    onCancel: handleCancel,
    onDelete: handleDelete,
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

  // El detalle se alimenta de la fila que esta vista ya tiene (trae todo lo del
  // retrieve, líneas incluidas), sin otra consulta.
  const detailNota = openDetailId === null ? undefined : findNota(openDetailId);

  // Detalle, emisión y cancelación sobreviven a que su nota salga de la lista
  // FILTRADA y a que una de las dos consultas esté cargando o falle: eso no dice
  // que la nota ya no exista (ver `findNota`).
  //
  // Solo se cierran si AMBAS listas cargaron y ninguna la trae: confirmar
  // mandaría la petición a una nota inexistente. Se ajusta en RENDER (patrón de
  // estado derivado de React: re-render inmediato sin pintar) y no en un efecto,
  // que dispararía `react-hooks/set-state-in-effect`.
  //
  // El BORRADO queda FUERA de esta comprobación a propósito: su propio optimista
  // hace desaparecer la fila, así que la guarda se cumpliría siempre y cerraría
  // el diálogo justo al confirmar. No lo necesita — no consulta la lista para
  // nada (ver `deleteTarget`) y al terminar la petición se cierra igual.
  const isGone = (id: number | null): boolean =>
    id !== null && hasLoaded && hasLoadedAll && findListedNota(id) === undefined;
  if (isGone(openDetailId)) closeDetail();
  if (isGone(emitTargetId)) setEmitTargetId(null);
  if (isGone(cancelTargetId)) setCancelTargetId(null);

  // Factura de la nota a emitir, FRESCA mientras su confirmación está abierta,
  // solo para AVISAR si aún no está timbrada (no bloquea: fuera de la empresa de
  // Facturama las facturas nunca tienen UUID). Eliminada o con timbrado pendiente
  // no se avisa aquí: el precheck de `useEmitirNotaCredito` la detiene con su
  // motivo exacto.
  const emitTargetNota = emitTargetId === null ? undefined : findNota(emitTargetId);
  const { data: emitTargetInvoice } = useInvoiceRetrieveFresh(emitTargetNota?.factura ?? null);
  const emitUnstampedWarning =
    emitTargetInvoice && getInvoiceEmitPrecheckReason(null, emitTargetInvoice) === null
      ? getInvoiceUnstampedEmitWarning(emitTargetInvoice)
      : null;

  // `DataTable` se monta SIEMPRE: recibe `isLoading`/`isError` y alterna solo su
  // cuerpo, de modo que el toolbar —búsqueda, filtros, refrescar, columnas y el
  // botón "+ Nueva nota"— sigue disponible durante la carga y ante un error.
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
      {/* Alto FIJO: la página hace scroll. Atenuada mientras aún muestra las
          filas del filtro anterior. */}
      <div
        className={`h-[44rem] flex flex-col transition-opacity${isPlaceholderData ? " opacity-60" : ""}`}
        aria-busy={isPlaceholderData}
      >
        <DataTable
          ref={tableRef}
          columns={columns}
          data={notasCredito}
          paginationResetKey={JSON.stringify(filters)}
          emptyMessage={
            hasActiveFilters
              ? "No hay notas de crédito con estos filtros."
              : "No hay notas de crédito registradas."
          }
          searchPlaceholder="Buscar folio, factura, cliente, vendedor, motivo o CFDI..."
          fillHeight
          onRefetch={refresh}
          isRefetching={isFetching}
          isLoading={isLoading}
          isError={isInitialError}
          errorTitle="Error al cargar las notas de crédito"
          errorMessage={listErrorMessage(error, "No se pudo cargar la información.")}
          onErrorRetry={refresh}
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
                <MainDialog
                  title={
                    <DialogHeader
                      title="Nueva Nota de Crédito"
                      subtitle="Crédito sobre una factura con saldo por cobrar"
                      statusColor="violet"
                      icon={NotaCreditoIcon}
                    />
                  }
                  open={isFormOpen}
                  onOpenChange={(open) => {
                    if (!open && formSubmitLockRef.current) return;
                    setIsFormOpen(open);
                  }}
                  maxWidth={DIALOG_WIDTH_SECTIONED_FORM}
                  trigger={
                    <Button
                      variant="primary"
                      rounded="full"
                      className="hover:scale-105 active:scale-95"
                    >
                      + Nueva nota
                    </Button>
                  }
                >
                  {/* Se monta solo mientras el diálogo está abierto: así los catálogos
                      de sus selectores se piden bajo demanda y cada alta arranca
                      limpia. */}
                  {isFormOpen && (
                    <CreditNoteForm
                      onSuccess={() => setIsFormOpen(false)}
                      submitLockRef={formSubmitLockRef}
                    />
                  )}
                </MainDialog>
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
          description={`¿Deseas emitir la nota ${etiqueta(emitTargetId)}? Su total se descontará del saldo por cobrar de la factura ligada y podrá marcarla como pagada. Después de emitirla ya no podrá eliminarse. ${CREDIT_NOTE_EMIT_STAMP_WARNING}${emitUnstampedWarning ? ` ${emitUnstampedWarning}` : ""}`}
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
            emitirNotaAsync({ id, label: etiqueta(id) })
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

      {/* Cancelar con el motivo obligatorio (EC-950). El candado contra el doble
          envío es la mutación por nota del diálogo: dos cancelaciones de una
          nota EMITIDA devolverían su importe dos veces a la cuenta por cobrar. */}
      <CancelReasonDialogFor
        target={cancelTargetId === null ? null : { id: cancelTargetId, folio: etiqueta(cancelTargetId) }}
        content={(nota) => creditNoteCancelDialogContent(queryClient, nota)}
        open={cancelTargetId !== null}
        onOpenChange={(open) => {
          if (!open) setCancelTargetId(null);
        }}
      />

      {deleteTarget !== null && (
        <ConfirmDialog
          open={true}
          // En vuelo queda abierta y bloqueada (`guardClose`).
          {...deleteLock.guardClose(
            deleteTarget.id,
            () => setDeleteTarget(null),
            deletingIds.includes(deleteTarget.id),
          )}
          title="Eliminar Borrador"
          // El borrado del backend es FÍSICO, no baja lógica: se dice sin rodeos.
          // Solo se ofrece sobre borradores, que nunca tocaron ningún saldo.
          // La etiqueta viene del objetivo capturado al abrir, no de la lista: la
          // fila ya no está ahí mientras la mutación corre.
          description={`¿Deseas eliminar el borrador ${deleteTarget.etiqueta}? Se borrará de forma PERMANENTE y no podrá recuperarse. Si prefieres conservar el rastro del documento, cancélalo en vez de eliminarlo.`}
          confirmText={
            deleteLock.isPending(deleteTarget.id) || deletingIds.includes(deleteTarget.id)
              ? "Eliminando..."
              : "Eliminar permanentemente"
          }
          cancelText="Volver"
          closeOnConfirm={false}
          onConfirm={() => {
            const id = deleteTarget.id;
            if (!deleteLock.acquire(id)) return;
            deleteNotaAsync(id)
              .catch(() => {})
              .finally(() => {
                deleteLock.release(id);
                setDeleteTarget((current) => (current?.id === id ? null : current));
              });
          }}
          confirmColor="red"
        />
      )}
    </div>
    </CreditNoteRowActionsProvider>
  );
}
