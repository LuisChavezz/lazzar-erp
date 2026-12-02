"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { DataTable, type DataTableHandle } from "@/src/components/DataTable";
import { ConfirmDialog } from "@/src/components/ConfirmDialog";
import { DocumentListFilters } from "@/src/components/DocumentListFilters";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import { useBackendToday } from "@/src/hooks/useBackendToday";
import { useDialogSession } from "@/src/hooks/useDialogSession";
import { useListExport } from "@/src/hooks/useListExport";
import { useRowActionLock } from "@/src/hooks/useRowActionLock";
import { useUrlFilters } from "@/src/hooks/useUrlFilters";
import { buildDistinctFilterOptions } from "@/src/utils/columnFilterOptions";
import { listErrorMessage } from "@/src/utils/listErrorMessage";
import { urlFiltersMatch } from "@/src/utils/urlFiltersMatch";
import { getFinanceCancelState, getFinanceWriteState, guardFinanceWrite } from "@/src/utils/financeWrite";
import { FINANCE_CANCEL_PERMISSION, FINANCE_WRITE_PERMISSION_REASON } from "@/src/constants/financePermissions";
import { CancelReasonDialogFor } from "@/src/features/document-cancellation/components/CancelReasonDialog";
import { cuentaPorPagarCancelDialogContent } from "../utils/cuentaPorPagarCancelAction";
import { getStaleRowDialogNotice } from "@/src/utils/staleRowDialogNotice";
import { useStaleNoticeToast } from "@/src/hooks/useStaleNoticeToast";
import type { CuentaPorPagar, CxPEstatus } from "../interfaces/accounts-payable.interface";
import { ACCOUNTS_PAYABLE_TABLE } from "../constants/accountsPayableTable";
import { useCuentasPorPagar } from "../hooks/useCuentasPorPagar";
import { useCuentaPorPagarDialogRecord } from "../hooks/useCuentaPorPagarDetail";
import {
  deleteCuentaPorPagarMutationKey,
  useDeleteCuentaPorPagar,
} from "../hooks/useDeleteCuentaPorPagar";
import { usePendingRecordIds } from "@/src/hooks/usePendingRecordIds";
import { AccountsPayableRowActionsProvider } from "../hooks/useAccountsPayableRowActions";
import {
  CXP_CONFLICT_FALLBACK_MESSAGE,
  parseCuentaPorPagarError,
} from "../utils/parseCuentaPorPagarError";
import { mapCuentasPorPagarToRows } from "../utils/accounts-payable.utils";
import { CXP_EXPORT_COLUMNS } from "../utils/cxpExport";
import {
  canOpenFacturaProveedor,
  getFacturaProveedorLabel,
  getProveedorLabel,
} from "../utils/cxpLabels";
import type { CuentaPorPagarRow } from "../interfaces/accounts-payable.interface";
import { getAccountsPayableHeaderFilters, getColumns } from "./AccountsPayableColumns";
import { AccountsPayableDetailDialog } from "./AccountsPayableDetailDialog";
import { RegisterAccountPayableDialog } from "./RegisterAccountPayableDialog";

/** Prefijo de todo lo de CxP en caché: listas, detalle y el selector de Pagos. */
const CUENTAS_POR_PAGAR_KEY = ["cuentas-por-pagar"];

const ROWS_LOADING = "Espera a que termine de cargar el filtro.";
const OPTIONS_ERROR = "No se pudieron cargar las opciones. Usa «Actualizar datos».";

/**
 * Textos del aviso de la confirmación de borrado que se cerró porque su cuenta
 * cambió por fuera (p. ej. se le aplicó un pago: pasa a `Parcial`/`Pagada` y ya
 * no se puede eliminar).
 */
const CXP_STALE_MESSAGES = {
  gone: "La cuenta por pagar ya no está disponible. Se actualizó el listado.",
  estadoChanged: (estatus: string) =>
    `La cuenta por pagar cambió a ${estatus.toLowerCase()} y ya no se eliminó. Se actualizó el listado.`,
  tienePagos:
    "La cuenta por pagar ya tiene pagos ligados y no se eliminó: ahora solo se puede cancelar. Se actualizó el listado.",
};

/** Cómo se nombra una cuenta en las confirmaciones; sin su fila, solo por su `#id`. */
const etiquetaDe = (
  id: number,
  cuenta?: Pick<CuentaPorPagar, "factura_proveedor" | "factura_proveedor_folio">,
) =>
  cuenta && canOpenFacturaProveedor(cuenta)
    ? `cuenta por pagar #${id} (factura ${getFacturaProveedorLabel(cuenta)})`
    : `cuenta por pagar #${id}`;

/**
 * Listado de cuentas por pagar, con el formato de Facturación (EC-1009, molde de
 * CxC). Fechas de emisión, proveedor y responsable filtran en el SERVIDOR y
 * viven en la URL (`ACCOUNTS_PAYABLE_TABLE`; la página envuelve la lista en
 * `<Suspense>`). La búsqueda, el orden, la página y los filtros de encabezado
 * (estatus y vencimiento) son de la tabla, en memoria: el endpoint no pagina.
 *
 * Los diálogos (detalle y borrado) leen la cuenta de su DETALLE
 * (`useCuentaPorPagarDialogRecord`, EC-1003), no de las listas: con filtros, una
 * lista puede no traerla o seguir mostrando las filas del filtro anterior.
 */
export default function AccountsPayableList() {
  const router = useRouter();
  const queryClient = useQueryClient();
  // "Hoy" del backend, UNO para la tabla, el filtro de vencimiento, la
  // exportación y el detalle; cambia solo al pasar la medianoche.
  const today = useBackendToday();
  const { filters, setFilter, hasActiveFilters, clearFilters } =
    useUrlFilters(ACCOUNTS_PAYABLE_TABLE);
  const {
    cuentasPorPagar,
    dataUpdatedAt,
    hasLoaded,
    isLoading,
    isFetching,
    isPlaceholderData,
    isInitialError,
    error,
    refetch,
  } = useCuentasPorPagar(filters);
  // El listado COMPLETO (sin filtros; sin filtros activos es la misma consulta de
  // arriba). De él salen las opciones de la barra, que así no se reducen al
  // filtrar.
  const {
    cuentasPorPagar: allCuentas,
    isLoading: isLoadingAll,
    isFetching: isFetchingAll,
    isInitialError: isErrorAll,
    refetch: refetchAll,
  } = useCuentasPorPagar();
  const optionsError = isErrorAll ? OPTIONS_ERROR : undefined;
  // Con filtros, "Actualizar datos" también relee la lista completa (opciones y
  // lo que se ve al limpiar). "Reintentar" la relee solo si nunca cargó.
  const refresh = () => {
    void refetch();
    if (hasActiveFilters) void refetchAll();
  };
  const retry = () => {
    void refetch();
    if (isErrorAll && hasActiveFilters) void refetchAll();
  };

  // Registrar y eliminar CxP exige `FINANCE_WRITE_PERMISSION` (EC-733). Sin él,
  // "Registrar CxP faltante" se oculta y "Eliminar cuenta" se muestra
  // deshabilitado con su motivo (`FINANCE_WRITE_PERMISSION_REASON`).
  const { data: session, status: sessionStatus } = useSession();
  const write = getFinanceWriteState(session?.user, sessionStatus);
  const { canWrite } = write;
  // "Cancelar cuenta" pide además `CANCELAR-FIN-PAGOS` (nucleo-erp#1356, EC-950).
  const cancel = getFinanceCancelState(session?.user, sessionStatus, FINANCE_CANCEL_PERMISSION.pagos);
  const [cancelTargetId, setCancelTargetId] = useState<number | null>(null);
  /**
   * Id de la cuenta cuyo borrado se CONFIRMÓ y cuyo diálogo sigue abierto. Se fija
   * al confirmar y se limpia en el mismo evento que cierra el diálogo. El hook la
   * consulta cuando llega un 409 para decidir si el aviso lo pinta el diálogo o un
   * toast; el estado de React no sirve ahí, porque el callback de la mutación
   * conserva el valor del render en que se creó.
   */
  const openDeleteIdRef = useRef<number | null>(null);
  // `mutateAsync`: el candado se libera sobre la PROMESA de cada llamada (los
  // callbacks de `mutate` solo corren para la última llamada del observer).
  const { mutateAsync: deleteCuentaAsync } = useDeleteCuentaPorPagar(undefined, {
    isConflictShownInDialog: (id) => openDeleteIdRef.current === id,
  });

  // Estado de los diálogos en la VISTA, no en la celda: una celda se desmonta al
  // ordenar, filtrar o paginar, y el borrado optimista saca la fila de la tabla.
  const [openDetailId, setOpenDetailId] = useState<number | null>(null);
  /**
   * La confirmación de borrado guarda el estatus con que se ABRIÓ: la guarda de
   * obsolescencia compara contra él. Lo que nombra se toma con `useDialogSession`
   * (más abajo): la mutación es optimista y física, así que la fila sale del
   * caché al confirmar.
   */
  const [deleteTarget, setDeleteTarget] = useState<{
    id: number;
    estatus: CxPEstatus;
  } | null>(null);
  /** Último 409 del borrado, atado a SU cuenta: habilita "Reintentar". */
  const [deleteConflict, setDeleteConflict] = useState<{
    id: number;
    message: string;
  } | null>(null);
  /** Aviso del diálogo de fila que se cerró por un cambio externo (toast desde un efecto). */
  const setStaleNotice = useStaleNoticeToast();

  // Candado de reenvío: un DELETE repetido responde 404 y pintaría un error justo
  // después de un borrado que sí funcionó.
  const deleteLock = useRowActionLock();
  // Borrados en vuelo leídos de la `MutationCache`: sobreviven a un remontaje
  // de la vista, que deja vacío el candado de fila.
  const pendingDeleteIds = usePendingRecordIds(deleteCuentaPorPagarMutationKey);

  // La cuenta del diálogo abierto (detalle o borrado: nunca a la vez, los dos
  // salen del menú de la fila). Su estado sale del detalle; la fila solo lo abre
  // al instante.
  const dialogId = openDetailId ?? deleteTarget?.id ?? null;
  const { cuenta: dialogCuenta, isGone } = useCuentaPorPagarDialogRecord(dialogId, {
    row: cuentasPorPagar.find((cuenta) => cuenta.id === dialogId),
    updatedAt: dataUpdatedAt,
  });
  /** La cuenta del diálogo abierto o, si no es esa, su fila. */
  const findCuenta = (id: number | null) =>
    id === null
      ? undefined
      : dialogCuenta?.id === id
        ? dialogCuenta
        : cuentasPorPagar.find((cuenta) => cuenta.id === id);
  // Cómo se llama la cuenta en cada confirmación, fijo desde que se abre
  // (CLAUDE.md: la confirmación que nombra el registro lo toma con
  // `useDialogSession`). La cancelación lo congela dentro de `CancelReasonDialogFor`.
  const deleteSession = useDialogSession(
    deleteTarget !== null,
    deleteTarget === null ? "" : etiquetaDe(deleteTarget.id, findCuenta(deleteTarget.id)),
  );
  const cancelCuenta = findCuenta(cancelTargetId);
  const isDeleteBusy =
    deleteTarget !== null &&
    (deleteLock.isPending(deleteTarget.id) || pendingDeleteIds.includes(deleteTarget.id));

  /**
   * Cierra el diálogo de borrado y limpia la ref. Sin `id` (Volver/Esc) cierra
   * siempre. Con `id` (resultado de una petición) solo si esa cuenta sigue siendo
   * la confirmada con el diálogo abierto: si el usuario ya lo cerró y abrió el de
   * otra, ese no se toca.
   */
  const closeDeleteDialog = (id?: number) => {
    if (id !== undefined && openDeleteIdRef.current !== id) return;
    openDeleteIdRef.current = null;
    setDeleteTarget(null);
  };

  // Los diálogos solo se cierran solos si el servidor confirma que la cuenta ya
  // no existe (un `404` de su lectura en esta apertura): que las listas no la
  // traigan no lo dice. Mientras el borrado PROPIO está en vuelo no se decide: lo
  // cierra el resultado de la petición. Se ajusta en RENDER (estado derivado).
  // Un objeto nuevo en cada cierre: la misma cuenta puede desaparecer dos veces.
  const [goneCuenta, setGoneCuenta] = useState<{ id: number } | null>(null);
  if (isGone && dialogId !== null && !isDeleteBusy) {
    setGoneCuenta({ id: dialogId });
    setOpenDetailId(null);
    setDeleteTarget(null);
    setDeleteConflict(null);
  }
  // Se dice por qué se cerró, y la fila sale de las listas.
  useEffect(() => {
    if (goneCuenta === null) return;
    toast.error(CXP_STALE_MESSAGES.gone, { id: `cxp-stale-${goneCuenta.id}-gone` });
    // Todo el prefijo, como el borrado y la cancelación: también el selector de
    // CxP de Pagos, que si no seguiría ofreciendo la cuenta.
    void queryClient.invalidateQueries({ queryKey: CUENTAS_POR_PAGAR_KEY });
  }, [goneCuenta, queryClient]);

  // Eliminar solo se ofrece sin pagos aplicados, y aplicar un pago siempre mueve
  // el estatus (`Parcial`/`Pagada`): si el detalle muestra que la cuenta de la
  // confirmación abierta cambió de estatus, se cierra con aviso. Hasta que el
  // detalle de ESTA cuenta llega, se compara contra el estatus de la apertura.
  const staleDelete = getStaleRowDialogNotice({
    resource: "cxp",
    targetId: deleteTarget?.id ?? null,
    target:
      deleteTarget !== null
        ? dialogCuenta?.id === deleteTarget.id
          ? dialogCuenta
          : { estatus: deleteTarget.estatus }
        : null,
    statusField: "estatus",
    expectedEstado: deleteTarget?.estatus ?? "Pendiente",
    isBusy: isDeleteBusy,
    messages: CXP_STALE_MESSAGES,
  });
  // Relectura tras cerrar la confirmación por obsolescencia (un objeto nuevo cada vez).
  const [staleRefresh, setStaleRefresh] = useState<object | null>(null);
  // Un pago ligado (aunque esté en borrador o cancelado) no mueve el estatus pero
  // hace que el backend rechace el borrado con un 400: la cuenta solo se cancela.
  const deleteGainedPayments =
    deleteTarget !== null &&
    !isDeleteBusy &&
    dialogCuenta?.id === deleteTarget.id &&
    dialogCuenta.tiene_pagos === true;
  const staleNotice =
    staleDelete ??
    (deleteGainedPayments
      ? { key: `cxp-stale-${deleteTarget.id}-tiene-pagos`, message: CXP_STALE_MESSAGES.tienePagos }
      : null);
  // La ref de "abierto" no se toca aquí (no se escribe una ref en render): solo
  // vale tras confirmar, y la siguiente confirmación la vuelve a fijar.
  if (staleNotice) {
    setDeleteTarget(null);
    setDeleteConflict(null);
    setStaleNotice(staleNotice);
    // El aviso dice que se actualizó el listado: la fuente ahora es el detalle,
    // así que la fila (que aún ofrece "Eliminar") se relee aquí.
    setStaleRefresh({});
  }
  useEffect(() => {
    if (staleRefresh !== null) void queryClient.invalidateQueries({ queryKey: CUENTAS_POR_PAGAR_KEY });
  }, [staleRefresh, queryClient]);

  const handleDelete = (cuenta: CuentaPorPagar) => {
    // El menú ya lo muestra deshabilitado sin el permiso; se repite aquí por si
    // la sesión cambió entre pintarlo y seleccionar.
    if (!guardFinanceWrite(write, FINANCE_WRITE_PERMISSION_REASON)) return;
    setDeleteConflict(null);
    setDeleteTarget({ id: cuenta.id, estatus: cuenta.estatus });
  };

  const handleCancel = (cuenta: CuentaPorPagar) => {
    if (!guardFinanceWrite(cancel, cancel.reason)) return;
    setCancelTargetId(cuenta.id);
  };

  /**
   * Una acción del menú de FILA, que no procede mientras se ven las filas del
   * filtro anterior. `rowsInert` no basta: un menú ya abierto vive en un portal.
   */
  const fromRow = (action: (cuenta: CuentaPorPagar) => void) => (cuenta: CuentaPorPagar) => {
    if (isPlaceholderData) toast.error(ROWS_LOADING, { id: "cxp-rows-loading" });
    else action(cuenta);
  };

  const rows = mapCuentasPorPagarToRows(cuentasPorPagar, today);
  // Columnas estáticas: callbacks y "en vuelo" van por
  // `AccountsPayableRowActionsProvider`. Las opciones de los filtros de
  // encabezado se arman con el listado completo.
  const columns = withHeaderFilters(
    getColumns(),
    mapCuentasPorPagarToRows(allCuentas, today),
    getAccountsPayableHeaderFilters(),
  );

  // Excel/PDF: EXACTAMENTE las filas que deja ver la tabla (filtros, búsqueda y
  // orden), y solo si son las del filtro vigente. `hasLoaded` es `false` en la
  // carga, en el error y mientras se ven las filas del filtro anterior; la URL
  // se revisa aparte porque cambia un instante antes que este render.
  const tableRef = useRef<DataTableHandle<CuentaPorPagarRow>>(null);
  const { exportCsv, exportPdf } = useListExport({
    getRows: () => {
      if (!hasLoaded || !urlFiltersMatch(ACCOUNTS_PAYABLE_TABLE, filters, window.location.search)) {
        throw new Error("Las cuentas por pagar aún se están actualizando. Intenta de nuevo.");
      }
      return tableRef.current?.getFilteredRows() ?? [];
    },
    columns: CXP_EXPORT_COLUMNS,
    title: "Cuentas por pagar",
    brand: "ERP LAZZAR · Finanzas",
    fileName: "cuentas-por-pagar",
    summary: (exported) =>
      `${exported.length} cuenta${exported.length === 1 ? "" : "s"} por pagar`,
  });

  const conflictMessage =
    deleteTarget !== null && deleteConflict?.id === deleteTarget.id
      ? deleteConflict.message
      : null;
  const detailCuenta = openDetailId !== null && dialogCuenta?.id === openDetailId ? dialogCuenta : null;

  // `DataTable` se monta SIEMPRE: recibe `isLoading`/`isError` y alterna solo su
  // cuerpo, así que el toolbar —búsqueda, exportación y "Registrar CxP
  // faltante"— sigue disponible durante la carga, ante un error y mientras carga
  // un filtro nuevo (entonces solo se bloquean las FILAS, `rowsInert`).
  return (
    <AccountsPayableRowActionsProvider
      value={{
        onViewDetail: fromRow((cuenta) => setOpenDetailId(cuenta.id)),
        onDelete: fromRow(handleDelete),
        onCancel: fromRow(handleCancel),
        onGoToPayments: () => router.push("/finance/payments"),
        busyIds: isDeleteBusy && deleteTarget !== null ? [deleteTarget.id] : [],
        write,
        cancel,
      }}
    >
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
            name: "proveedor",
            label: "Proveedor",
            allLabel: "Todos los proveedores",
            value: filters.proveedor,
            options: buildDistinctFilterOptions(allCuentas, (r) => r.proveedor, getProveedorLabel),
            isLoading: isLoadingAll,
            optionsError,
            fallbackLabel: (id) => `Proveedor #${id}`,
            onChange: (id) => setFilter("proveedor", id),
          }}
          responsable={{
            name: "responsable",
            label: "Responsable",
            allLabel: "Todos los responsables",
            value: filters.responsable,
            options: buildDistinctFilterOptions(
              allCuentas,
              (r) => r.responsable,
              (r) => r.responsable_nombre,
            ),
            isLoading: isLoadingAll,
            optionsError,
            fallbackLabel: (id) => `Responsable #${id}`,
            onChange: (id) => setFilter("responsable", id),
          }}
          hasActiveFilters={hasActiveFilters}
          onClear={clearFilters}
        />
        {/* Alto FIJO: la página hace scroll. */}
        <div className="h-[44rem] flex flex-col">
          <DataTable
            ref={tableRef}
            columns={columns}
            data={rows}
            // Las del filtro anterior ya no se actualizan: no se actúa sobre ellas.
            rowsInert={isPlaceholderData}
            // También con el número de filas: un alta ("Registrar CxP faltante")
            // vuelve a la página 1, donde aparece la cuenta nueva.
            paginationResetKey={JSON.stringify([filters, cuentasPorPagar.length])}
            emptyMessage={
              hasActiveFilters
                ? "No hay cuentas por pagar con estos filtros."
                : "No hay cuentas por pagar registradas."
            }
            searchPlaceholder="Buscar CxP, factura, proveedor o responsable..."
            fillHeight
            onRefetch={refresh}
            // La primera carga de un filtro ya la indican las filas atenuadas: no
            // desactiva "Actualizar datos".
            isRefetching={(isFetching && !isPlaceholderData) || isFetchingAll}
            isLoading={isLoading}
            isError={isInitialError}
            errorTitle="Error al cargar las cuentas por pagar"
            errorMessage={listErrorMessage(error, "No se pudo cargar la información.")}
            onErrorRetry={retry}
            loadingAriaLabel="Cargando cuentas por pagar"
            getRowId={(row) => String(row.id)}
            actionButton={
              <div className="flex items-center gap-2 shrink-0">
                <ListExportButtons
                  subject="cuentas por pagar"
                  disabled={!hasLoaded}
                  onExcel={() => void exportCsv()}
                  onPdf={() => void exportPdf()}
                />
                {/* Sin permiso de escritura no hay alta: el botón se oculta. */}
                {canWrite && <RegisterAccountPayableDialog />}
              </div>
            }
          />
        </div>

        {detailCuenta && (
          <AccountsPayableDetailDialog
            cuenta={detailCuenta}
            today={today}
            open={true}
            onOpenChange={(open) => {
              if (!open) setOpenDetailId(null);
            }}
          />
        )}

        {/* "Cancelar cuenta" con el motivo obligatorio (EC-950/974). */}
        <CancelReasonDialogFor
          target={cancelCuenta ?? null}
          content={cuentaPorPagarCancelDialogContent}
          open={cancelTargetId !== null}
          onOpenChange={(open) => {
            if (!open) setCancelTargetId(null);
          }}
        />

        {deleteTarget !== null && (
          <ConfirmDialog
            open={true}
            // En vuelo queda abierta y bloqueada, con la misma regla que
            // `guardClose`; el resultado de la petición decide el cierre. Va en
            // línea porque `closeDeleteDialog` escribe una ref, y pasársela al
            // helper durante el render la leería en render (`react-hooks/refs`).
            busy={isDeleteBusy}
            onOpenChange={(open) => {
              if (open || deleteLock.isHeld(deleteTarget.id)) return;
              closeDeleteDialog();
              setDeleteConflict(null);
            }}
            title={conflictMessage ? "No se pudo eliminar todavía" : "Eliminar Cuenta por Pagar"}
            // El borrado del backend es FÍSICO: se dice sin rodeos. Solo se ofrece
            // sobre cuentas sin pagos ligados.
            description={
              conflictMessage
                ? `${conflictMessage} La cuenta no se eliminó; puedes reintentar.`
                : `¿Deseas eliminar la ${deleteSession.snapshot}? Se borrará de forma PERMANENTE y no podrá recuperarse.`
            }
            confirmText={
              deleteLock.isPending(deleteTarget.id)
                ? "Eliminando..."
                : conflictMessage
                  ? "Reintentar"
                  : "Eliminar permanentemente"
            }
            cancelText="Volver"
            // `closeOnConfirm={false}`: el cierre lo decide el resultado. Un 409
            // DEJA el diálogo abierto con "Reintentar"; el éxito y cualquier otro
            // error lo cierran (el toast del hook ya explicó el motivo).
            closeOnConfirm={false}
            onConfirm={() => {
              const id = deleteTarget.id;
              if (!deleteLock.acquire(id)) return;
              openDeleteIdRef.current = id;
              setDeleteConflict(null);
              deleteCuentaAsync(id)
                .then(() => closeDeleteDialog(id))
                .catch((err: unknown) => {
                  const parsed = parseCuentaPorPagarError(
                    err,
                    "Error al eliminar la cuenta por pagar.",
                  );
                  if (parsed.kind === "conflict") {
                    setDeleteConflict({
                      id,
                      message: parsed.formError ?? CXP_CONFLICT_FALLBACK_MESSAGE,
                    });
                    return;
                  }
                  closeDeleteDialog(id);
                })
                .finally(() => deleteLock.release(id));
            }}
            confirmColor="red"
          />
        )}
      </div>
    </AccountsPayableRowActionsProvider>
  );
}
