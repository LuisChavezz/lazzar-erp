"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import { DataTable, type DataTableHandle } from "@/src/components/DataTable";
import { DocumentListFilters } from "@/src/components/DocumentListFilters";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { Button } from "@/src/components/Button";
import { MainDialog } from "@/src/components/MainDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { ConfirmDialog } from "@/src/components/ConfirmDialog";
import { FormErrorBanner } from "@/src/components/FormErrorBanner";
import { ContabilidadIcon } from "@/src/components/Icons";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import { DIALOG_WIDTH_SECTIONED_FORM } from "@/src/constants/dialogWidths";
import { getFinanceCancelState, getFinanceWriteState, guardFinanceWrite } from "@/src/utils/financeWrite";
import { FINANCE_CANCEL_PERMISSION, POLIZA_WRITE_PERMISSION_REASON } from "@/src/constants/financePermissions";
import { CancelReasonDialogFor } from "@/src/features/document-cancellation/components/CancelReasonDialog";
import { listErrorMessage } from "@/src/utils/listErrorMessage";
import { urlFiltersMatch } from "@/src/utils/urlFiltersMatch";
import { buildDistinctFilterOptions } from "@/src/utils/columnFilterOptions";
import { getStaleRowDialogNotice } from "@/src/utils/staleRowDialogNotice";
import { useDialogRecord } from "@/src/hooks/useDialogRecord";
import { useDialogSession } from "@/src/hooks/useDialogSession";
import { useListExport } from "@/src/hooks/useListExport";
import { useUrlFilters } from "@/src/hooks/useUrlFilters";
import { useRowActionLock } from "@/src/hooks/useRowActionLock";
import { useSessionCompanyId } from "@/src/features/workspace/hooks/useSessionCompany";
import type { Branch } from "@/src/features/branches/interfaces/branch.interface";
import { useCompanyBranches } from "@/src/features/branches/hooks/useCompanyBranches";
import { useCostCenters } from "@/src/features/cost-centers/hooks/useCostCenters";
import {
  POLIZA_DESCUADRADA_MESSAGE,
  POLIZA_SIN_IMPORTES_MESSAGE,
} from "../schemas/poliza.schema";
import { POLIZAS_TABLE } from "../constants/polizasTable";
import { getColumns, POLIZA_HEADER_FILTERS } from "./PolizaColumns";
import { PolizaDetailDialog } from "./PolizaDetailDialog";
import PolizaForm from "./PolizaForm";
import { polizaDetailKey, polizaDetailOptions } from "../hooks/polizaDetailOptions";
import { refreshPolizaLists, writePolizaState } from "../hooks/polizaQueryCache";
import { usePolizas } from "../hooks/usePolizas";
import { useContabilizarPoliza } from "../hooks/useContabilizarPoliza";
import { useDeletePoliza } from "../hooks/useDeletePoliza";
import { usePolizaCreateRecovery } from "../hooks/usePolizaCreateRecovery";
import { PolizaChangedError } from "../hooks/requireUnchangedPoliza";
import {
  PolizaRowActionsProvider,
  usePendingPolizaIds,
} from "../hooks/usePolizaRowActions";
import { polizaCancelDialogContent } from "../utils/polizaCancelAction";
import { getPolizaCancelBlockReason } from "../utils/polizaCancelBlock";
import { POLIZA_EXPORT_COLUMNS } from "../utils/polizaExport";
import { getPolizaCuadre, getPolizaLabel, getResponsableLabel } from "../utils/polizaLabels";
import {
  POLIZA_GONE_MESSAGE,
  POLIZA_STATUS_CHANGED_MESSAGES,
  type PolizaActionType,
} from "../utils/polizaStaleMessages";
import type { Poliza, PolizaListRow } from "../interfaces/poliza.interface";

const ROWS_LOADING = "Espera a que termine de cargar el filtro.";
const OPTIONS_ERROR = "No se pudieron cargar las opciones. Usa «Actualizar datos».";

/**
 * Filas con el nombre de su sucursal. `branches` es `mis-sucursales`: una póliza
 * de otra sucursal de la empresa puede no estar ahí y queda como `Sucursal #N`.
 */
const withSucursalNames = (
  polizas: readonly Poliza[],
  branches: readonly Branch[],
): PolizaListRow[] => {
  const names = new Map(branches.map((branch) => [branch.id, branch.nombre]));
  return polizas.map((poliza) => ({
    ...poliza,
    sucursal_nombre: names.get(poliza.sucursal) || `Sucursal #${poliza.sucursal}`,
  }));
};

/**
 * Listado de pólizas, con el formato de Facturación (`InvoiceList`). Las fechas
 * y el responsable filtran en el SERVIDOR y viven en la URL (`POLIZAS_TABLE`; la
 * página envuelve la lista en `<Suspense>`). La búsqueda, el orden, la página y
 * los filtros de encabezado (estatus, cuadre y tipo) son de la tabla, en
 * memoria: el endpoint no pagina.
 */
export default function PolizaList() {
  // Toda escritura de pólizas exige `FINANCE_WRITE_PERMISSION` (EC-733). Sin él,
  // "+ Nueva póliza" se oculta y las acciones del menú se muestran deshabilitadas
  // con su motivo (`POLIZA_WRITE_PERMISSION_REASON`).
  const { data: session, status: sessionStatus } = useSession();
  const write = getFinanceWriteState(session?.user, sessionStatus);
  const { canWrite } = write;
  // Cancelar pide además `CANCELAR-FIN-POLIZAS` (nucleo-erp#1356, EC-950).
  const cancel = getFinanceCancelState(
    session?.user,
    sessionStatus,
    FINANCE_CANCEL_PERMISSION.polizas,
    POLIZA_WRITE_PERMISSION_REASON,
  );
  const queryClient = useQueryClient();

  const { filters, setFilter, hasActiveFilters, clearFilters } = useUrlFilters(POLIZAS_TABLE);
  const {
    polizas,
    dataUpdatedAt,
    hasLoaded,
    isLoading,
    isFetching,
    isPlaceholderData,
    isInitialError,
    error,
    refetch,
  } = usePolizas(filters);
  // El listado COMPLETO (sin filtros, la misma consulta de arriba). De él salen
  // las opciones del responsable en la barra y los valores desconocidos de los
  // filtros de encabezado, que así no se reducen al filtrar.
  const {
    polizas: allPolizas,
    hasLoaded: hasLoadedAll,
    isLoading: isLoadingAll,
    isFetching: isFetchingAll,
    isInitialError: isErrorAll,
    refetch: refetchAll,
  } = usePolizas();
  // Sin filtros, la lista completa es la misma consulta: basta con `refetch`.
  // Con filtros, "Actualizar datos" también la relee (de ella salen las opciones
  // y lo que se ve al limpiar los filtros). "Reintentar" solo si nunca cargó.
  const refresh = () => {
    void refetch();
    if (hasActiveFilters) void refetchAll();
  };
  const retry = () => {
    void refetch();
    if (isErrorAll && hasActiveFilters) void refetchAll();
  };

  // `mutateAsync` y no `mutate`: cada confirmación se cierra sobre la PROMESA de
  // SU llamada. Los callbacks por llamada de `mutate` solo corren para la ÚLTIMA
  // del observer, así que con dos filas en vuelo el cierre de la primera se
  // perdería.
  const { mutateAsync: contabilizarPolizaAsync } = useContabilizarPoliza();
  const { mutateAsync: deletePolizaAsync } = useDeletePoliza();
  // Acciones en vuelo POR PÓLIZA (contabilizar, cancelar, eliminar), leídas de
  // la MutationCache: `isPending` de cada hook solo recuerda su última llamada y
  // no dice QUÉ póliza está en vuelo.
  const busyIds = usePendingPolizaIds();
  // Candado SÍNCRONO por fila (`useRowActionLock`): el "en vuelo" de la
  // MutationCache (`busyIds`) llega en un render posterior, así que el segundo
  // clic de un doble clic lo encontraría libre y mandaría otra petición. La ref
  // del candado ya está tomada en ese segundo clic.
  const rowLock = useRowActionLock();
  const isBusy = (id: number | null) => id !== null && (busyIds.includes(id) || rowLock.isPending(id));

  // Catálogos para poner NOMBRE a lo que el backend manda solo con su id: la
  // sucursal (en la lista y en el detalle) y el centro de costo (en el detalle).
  // Se piden aquí —y no dentro del diálogo— para que abrir varias pólizas
  // seguidas no dispare una consulta por apertura; comparten caché con las del
  // formulario de alta.
  const {
    branches,
    hasLoaded: hasLoadedBranches,
    isInitialError: isErrorBranches,
    refetch: refetchBranches,
  } = useCompanyBranches(useSessionCompanyId());
  const { centrosCosto } = useCostCenters({ activo: true });

  // Filas con el nombre de su sucursal, para la búsqueda y la exportación. Va en
  // la FILA y no en el accessor: TanStack guarda el valor de cada celda, y las
  // sucursales pueden llegar después que las pólizas. `useMemo` explícito: otro
  // arreglo en cada render (p. ej. al abrir un diálogo) regresaría la tabla a la
  // página 1, y eso no puede depender de la memoización del compilador.
  const rows = useMemo(() => withSucursalNames(polizas, branches), [polizas, branches]);
  const allRows = useMemo(() => withSucursalNames(allPolizas, branches), [allPolizas, branches]);

  const [isFormOpen, setIsFormOpen] = useState(false);
  // Candado del envío del alta (ver `usePolizaForm`): se toma al enviar, ANTES de
  // la validación, y se lee en el `onOpenChange` del diálogo, así que no se cierra
  // (X, Cerrar, Esc) a media petición: escondería su resultado y se podría reabrir
  // y registrar la misma póliza dos veces.
  const formSubmitLockRef = useRef(false);
  // Un alta sin respuesta bloquea también el formulario que se abra después.
  const createRecovery = usePolizaCreateRecovery(hasActiveFilters);
  const setFormOpen = (open: boolean) => {
    // Otro formulario es otra póliza: el aviso de "sí se guardó" no lo bloquea.
    if (!open) createRecovery.clearSaved();
    setIsFormOpen(open);
  };
  // Estado de TODOS los diálogos en la vista, no en la celda de acciones: una
  // celda se desmonta al ordenar, filtrar o paginar, y las mutaciones cambian el
  // `estatus` —que es justo uno de los filtros—, así que con el filtro
  // "Borrador" activo la fila abandona la tabla en cuanto la mutación corre y un
  // diálogo montado en la celda se cerraría solo a media confirmación.
  const [openDetailId, setOpenDetailId] = useState<number | null>(null);
  /**
   * La confirmación abierta (a lo más una) y su póliza tal como estaba al
   * ABRIRLA: de ahí salen su nombre y el estatus que se confirma. El efecto de
   * cancelar depende de ese estatus (un `Borrador` solo se cancela; una
   * `Contabilizada` genera además una contrapóliza).
   */
  const [action, setAction] = useState<{ type: PolizaActionType; poliza: Poliza } | null>(null);
  /**
   * Un diálogo se cerró solo (`message`, en un toast) o su póliza cambió de
   * estatus (`poliza`, la leída, que se escribe en las listas). El toast y la
   * relectura salen de un efecto.
   */
  const [listSync, setListSync] = useState<
    { key: string; message?: string; poliza?: Poliza } | null
  >(null);

  // El menú ya deshabilita las escrituras sin el permiso; se repite aquí por si
  // la sesión cambió entre pintarlo y seleccionar.
  const guardWrite = () => guardFinanceWrite(write, POLIZA_WRITE_PERMISSION_REASON);

  /**
   * Contabilizar desde el listado — el camino que NO pasa por el esquema del
   * formulario (el alta con intención "Contabilizada" sí lo hace).
   *
   * Por eso la regla del cuadre se repite aquí (`getPolizaCuadre`): el backend
   * contabilizaría una póliza vacía, que ya no podría eliminarse. El menú ya
   * deshabilita la opción; esta guarda es la que garantiza el invariante.
   */
  const handleContabilizar = (poliza: Poliza) => {
    if (!guardWrite()) return;
    const cuadre = getPolizaCuadre(poliza);
    if (cuadre === "Sin importes") {
      toast.error(POLIZA_SIN_IMPORTES_MESSAGE);
      return;
    }
    if (cuadre === "No cuadra") {
      toast.error(POLIZA_DESCUADRADA_MESSAGE);
      return;
    }
    setAction({ type: "post", poliza });
  };

  // Columnas estáticas: callbacks y "en vuelo" van por `PolizaRowActionsProvider`
  // (sin `useMemo`/`useCallback`: el React Compiler memoiza el componente). Las
  // opciones de los filtros salen de su catálogo; los valores desconocidos, del
  // listado completo o, mientras no carga (o si falló), de las filas en pantalla.
  const columns = withHeaderFilters(getColumns(), hasLoadedAll ? allRows : rows, POLIZA_HEADER_FILTERS);

  // Excel/PDF: EXACTAMENTE las filas que deja ver la tabla (filtros, búsqueda y
  // orden), y solo si son las del filtro vigente. `hasLoaded` es `false` en la
  // carga, en el error y mientras se ven las filas del filtro anterior; la URL
  // se revisa aparte porque cambia un instante antes que este render. Sin las
  // sucursales, el archivo llevaría `Sucursal #N`: se espera a que carguen y, si
  // fallaron, se dice en vez de exportar ids.
  const tableRef = useRef<DataTableHandle<PolizaListRow>>(null);
  const { exportCsv, exportPdf } = useListExport({
    getRows: () => {
      if (!hasLoaded || !urlFiltersMatch(POLIZAS_TABLE, filters, window.location.search)) {
        throw new Error("Las pólizas aún se están actualizando. Intenta de nuevo.");
      }
      if (!hasLoadedBranches) {
        if (!isErrorBranches) throw new Error("Las sucursales aún se están cargando. Intenta de nuevo.");
        void refetchBranches();
        throw new Error(
          "No se pudieron cargar los nombres de las sucursales: el archivo saldría con sus ids. Se volvieron a pedir; intenta de nuevo.",
        );
      }
      return tableRef.current?.getFilteredRows() ?? [];
    },
    columns: POLIZA_EXPORT_COLUMNS,
    title: "Pólizas contables",
    brand: "ERP LAZZAR · Finanzas",
    fileName: "polizas",
    summary: (exported) => `${exported.length} póliza${exported.length === 1 ? "" : "s"}`,
  });

  /**
   * Una acción del menú de FILA, que no procede mientras se ven las filas del
   * filtro anterior. `rowsInert` no basta: un menú ya abierto vive en un portal.
   */
  const fromRow = (run: (poliza: Poliza) => void) => (poliza: Poliza) => {
    if (isPlaceholderData) toast.error(ROWS_LOADING, { id: "poliza-rows-loading" });
    else run(poliza);
  };

  // La póliza del diálogo abierto. Su estado sale de su detalle
  // (`polizaDetailOptions`); la fila solo lo abre al instante.
  const dialogId = openDetailId ?? action?.poliza.id ?? null;
  const { record: dialogPoliza, isGone } = useDialogRecord(dialogId, {
    options: polizaDetailOptions(dialogId),
    row: polizas.find((poliza) => poliza.id === dialogId),
    rowUpdatedAt: dataUpdatedAt,
    toastId: "poliza-dialog-refetch-error",
  });

  /** Cierra una confirmación, solo si sigue siendo la de esa póliza. */
  const closeAction = (type: PolizaActionType, id: number) =>
    setAction((current) =>
      current?.type === type && current.poliza.id === id ? null : current,
    );

  // Los diálogos solo se cierran solos si el servidor confirma que la póliza ya
  // no existe: un `404` de su lectura. Que la lista no la traiga no lo dice. Con
  // una acción en curso, el `404` espera: cerrar escondería su resultado. Al
  // terminar se relee, y decide esa lectura. Se ajusta en RENDER (estado
  // derivado) y no en un efecto, que dispararía `react-hooks/set-state-in-effect`.
  const isRereading = useIsFetching({ queryKey: polizaDetailKey(dialogId), exact: true }) > 0;
  if (isGone && dialogId !== null && !isBusy(dialogId) && !isRereading) {
    setListSync({ key: "poliza-gone", message: POLIZA_GONE_MESSAGE });
    setOpenDetailId(null);
    setAction(null);
  }

  // Cada confirmación espera el estatus con que se abrió. Si su detalle muestra
  // otro (otra persona la contabilizó o la canceló), NO se cierra: muestra el
  // aviso dentro y deshabilita confirmar, que dispararía una acción que ya no
  // aplica o con un texto que ya no describe su efecto. Lo escrito (el motivo)
  // se conserva. Solo un `404` o un borrado exitoso la cierran. Mientras la
  // acción PROPIA está en vuelo no se decide: su resultado también cambia el
  // detalle, y la confirmación la cierra ella. Sin detalle todavía
  // (`undefined`) tampoco: no dice que la póliza no exista.
  //
  // Ni en la pasada de render en que se ABRE la confirmación: `useDialogRecord`
  // toma su copia ajustando el estado en render, así que esa pasada (que React
  // descarta y repite) aún trae la de la apertura anterior. Si fue de esta misma
  // póliza, con otro estatus (se acaba de contabilizar), se leería como un cambio
  // de otra sesión y la confirmación se abriría con un aviso falso.
  const [settledAction, setSettledAction] = useState(action);
  if (settledAction !== action) setSettledAction(action);
  const staleAction =
    action && action === settledAction && dialogPoliza
      ? getStaleRowDialogNotice({
          resource: `poliza-${action.type}`,
          targetId: action.poliza.id,
          target: dialogPoliza,
          statusField: "estatus",
          expectedEstado: action.poliza.estatus,
          isBusy: isBusy(action.poliza.id),
          messages: {
            gone: POLIZA_GONE_MESSAGE,
            estadoChanged: POLIZA_STATUS_CHANGED_MESSAGES[action.type],
          },
        })
      : null;
  // Una vez por estatus nuevo, se ponen al día las listas (ver el efecto).
  const [syncedStaleKey, setSyncedStaleKey] = useState<string | null>(null);
  if (staleAction && staleAction.key !== syncedStaleKey) {
    setSyncedStaleKey(staleAction.key);
    setListSync({ key: staleAction.key, poliza: dialogPoliza ?? undefined });
  }
  /** El aviso de la confirmación `type`, si ya no procede. */
  const staleNotice = (type: PolizaActionType) =>
    action?.type === type ? (staleAction?.message ?? null) : null;
  // Se dice por qué se cerró y se ponen al día las listas, que pueden ser
  // anteriores al detalle: la fila no debe volver a ofrecer la acción aunque la
  // relectura falle.
  useEffect(() => {
    if (!listSync) return;
    const { key, message, poliza } = listSync;
    if (message) toast.error(message, { id: key });
    void (async () => {
      if (poliza) await writePolizaState(queryClient, poliza.id, poliza);
      await refreshPolizaLists(queryClient);
    })();
  }, [listSync, queryClient]);

  const targetOf = (type: PolizaActionType) => (action?.type === type ? action.poliza : null);
  const postTarget = targetOf("post");
  const deleteTarget = targetOf("delete");
  // La copia conserva el nombre mientras cada confirmación se cierra.
  const postPoliza = useDialogSession(postTarget !== null, postTarget).snapshot;
  const deleteSession = useDialogSession(deleteTarget !== null, deleteTarget);
  const deletePoliza = deleteSession.snapshot;

  // `DataTable` se monta SIEMPRE: recibe `isLoading`/`isError` y alterna solo su
  // cuerpo, de modo que el toolbar —búsqueda, refrescar, columnas y el botón
  // "+ Nueva póliza"— sigue disponible durante la carga, ante un error y mientras
  // carga un filtro nuevo. En este último caso solo se bloquean las FILAS
  // (`rowsInert`), que son las del filtro anterior, y la exportación.
  return (
    <PolizaRowActionsProvider
      value={{
        onViewDetail: fromRow((poliza) => setOpenDetailId(poliza.id)),
        onContabilizar: fromRow(handleContabilizar),
        onCancel: fromRow((poliza) => {
          if (!guardFinanceWrite(cancel, cancel.reason)) return;
          const blockReason = getPolizaCancelBlockReason(poliza);
          if (blockReason) toast.error(blockReason);
          else setAction({ type: "cancel", poliza });
        }),
        onDelete: fromRow((poliza) => {
          if (guardWrite()) setAction({ type: "delete", poliza });
        }),
        busyIds,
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
            fromLabel: "Fecha desde",
          }}
          responsable={{
            name: "usuario_creacion",
            label: "Responsable",
            allLabel: "Todos los responsables",
            value: filters.usuario_creacion,
            options: buildDistinctFilterOptions(allPolizas, (r) => r.usuario_creacion, getResponsableLabel),
            isLoading: isLoadingAll,
            optionsError: isErrorAll ? OPTIONS_ERROR : undefined,
            fallbackLabel: (id) => `Usuario #${id}`,
            onChange: (id) => setFilter("usuario_creacion", id),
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
            // Un filtro nuevo vuelve a la página 1. También un alta: sin el
            // número de filas, quien esté en la página 2 no vería su póliza.
            paginationResetKey={JSON.stringify([filters, polizas.length])}
            emptyMessage={
              hasActiveFilters
                ? "No hay pólizas con estos filtros."
                : "No hay pólizas registradas."
            }
            searchPlaceholder="Buscar póliza, origen, concepto..."
            fillHeight
            onRefetch={refresh}
            // La primera carga de un filtro ya la indican las filas atenuadas: no
            // desactiva "Actualizar datos".
            isRefetching={(isFetching && !isPlaceholderData) || isFetchingAll}
            isLoading={isLoading}
            isError={isInitialError}
            errorTitle="Error al cargar las pólizas"
            errorMessage={listErrorMessage(error, "No se pudo cargar la información.")}
            onErrorRetry={retry}
            loadingAriaLabel="Cargando pólizas"
            getRowId={(row) => String(row.id)}
            actionButton={
              <div className="flex items-center gap-2 shrink-0">
                <ListExportButtons
                  subject="pólizas"
                  // Con las sucursales fallidas queda activo: el clic dice por qué
                  // no exporta y las vuelve a pedir.
                  disabled={!hasLoaded || (!hasLoadedBranches && !isErrorBranches)}
                  onExcel={() => void exportCsv()}
                  onPdf={() => void exportPdf()}
                />
                {/* Sin permiso de escritura no hay alta: el botón se oculta. */}
                {canWrite && (
                  <MainDialog
                    title={
                      <DialogHeader
                        title="Nueva Póliza"
                        subtitle="Asiento contable de partida doble: los cargos deben igualar a los abonos"
                        statusColor="indigo"
                        icon={ContabilidadIcon}
                      />
                    }
                    open={isFormOpen}
                    onOpenChange={(open) => {
                      if (!open && formSubmitLockRef.current) return;
                      setFormOpen(open);
                    }}
                    maxWidth={DIALOG_WIDTH_SECTIONED_FORM}
                    trigger={
                      <Button
                        variant="primary"
                        rounded="full"
                        className="hover:scale-105 active:scale-95"
                      >
                        + Nueva póliza
                      </Button>
                    }
                  >
                    {/* Se monta solo mientras el diálogo está abierto: así los catálogos
                        de sus selectores se piden bajo demanda y cada alta arranca
                        limpia. */}
                    {isFormOpen && (
                      <PolizaForm
                        onSuccess={() => setFormOpen(false)}
                        submitLockRef={formSubmitLockRef}
                        recovery={createRecovery}
                      />
                    )}
                  </MainDialog>
                )}
              </div>
            }
          />
        </div>

        {openDetailId !== null && dialogPoliza && (
          <PolizaDetailDialog
            poliza={dialogPoliza}
            centrosCosto={centrosCosto}
            branches={branches}
            open={true}
            onOpenChange={(open) => {
              if (!open) setOpenDetailId(null);
            }}
          />
        )}

        {postPoliza && (
          <ConfirmDialog
            open={postTarget !== null}
            // En vuelo queda abierta y bloqueada (ver `guardClose`).
            {...rowLock.guardClose(
              postPoliza.id,
              () => closeAction("post", postPoliza.id),
              isBusy(postPoliza.id),
            )}
            title="Contabilizar Póliza"
            description={`¿Deseas contabilizar la póliza ${getPolizaLabel(postPoliza)}? El asiento pasará a formar parte de la contabilidad y ya no podrá eliminarse: solo cancelarse. El servidor volverá a verificar que los cargos igualen a los abonos.`}
            confirmText={isBusy(postPoliza.id) ? "Contabilizando..." : "Contabilizar"}
            cancelText="Volver"
            // `closeOnConfirm={false}`: por defecto el diálogo se cierra al instante
            // y la etiqueta de "Contabilizando..." nunca alcanzaría a pintarse. El
            // cierre lo hace el `finally`, cuando la petición y su refetch terminaron.
            closeOnConfirm={false}
            // Cerrada (en su animación de salida) o con la póliza ya cambiada, no
            // se confirma: `postPoliza` es la copia que solo conserva el texto.
            confirmDisabled={postTarget === null || staleNotice("post") !== null}
            onConfirm={() => {
              if (postTarget === null || staleNotice("post") !== null) return;
              const { id } = postTarget;
              // Una póliza ya en vuelo no se vuelve a mandar (doble clic, o reabrir
              // mientras su acción sigue pendiente).
              if (isBusy(id) || !rowLock.acquire(id)) return;
              contabilizarPolizaAsync(id)
                // El hook ya avisó del error con su toast; aquí solo se evita el
                // rechazo no manejado de la promesa.
                .catch(() => {})
                // Solo cierra SU confirmación: si mientras tanto se abrió la de
                // otra póliza, esa no se toca.
                .finally(() => {
                  rowLock.release(id);
                  closeAction("post", id);
                });
            }}
            confirmColor="green"
          >
            <FormErrorBanner message={staleNotice("post")} />
          </ConfirmDialog>
        )}

        {/* Cancelar con el motivo obligatorio (EC-950). El texto sale de la póliza
            con que se ABRIÓ; el candado por póliza es la mutación del diálogo. */}
        <CancelReasonDialogFor
          target={targetOf("cancel")}
          content={(poliza) => polizaCancelDialogContent(queryClient, poliza, getPolizaLabel(poliza))}
          open={action?.type === "cancel"}
          notice={staleNotice("cancel")}
          onOpenChange={(open) => {
            if (!open) setAction((current) => (current?.type === "cancel" ? null : current));
          }}
        />

        {deletePoliza && (
          <ConfirmDialog
            key={deleteSession.id}
            open={deleteTarget !== null}
            // En vuelo queda abierta y bloqueada (ver `guardClose`).
            {...rowLock.guardClose(
              deletePoliza.id,
              () => closeAction("delete", deletePoliza.id),
              isBusy(deletePoliza.id),
            )}
            title="Eliminar Borrador"
            // El borrado del backend es FÍSICO, no baja lógica, y arrastra todos los
            // movimientos: se dice sin rodeos. El nombre sale de la póliza con que
            // se abrió: su fila ya no está en las listas mientras la mutación corre.
            description={`¿Deseas eliminar el borrador ${getPolizaLabel(deletePoliza)}? La póliza y todos sus movimientos se borrarán de forma PERMANENTE y no podrán recuperarse. Si prefieres conservar el rastro del documento, cancélala en vez de eliminarla.`}
            confirmText={isBusy(deletePoliza.id) ? "Eliminando..." : "Eliminar permanentemente"}
            cancelText="Volver"
            closeOnConfirm={false}
            confirmDisabled={deleteTarget === null || staleNotice("delete") !== null}
            onConfirm={() => {
              if (deleteTarget === null || staleNotice("delete") !== null) return;
              const { id } = deleteTarget;
              if (isBusy(id) || !rowLock.acquire(id)) return;
              deletePolizaAsync(id)
                .then(
                  () => closeAction("delete", id),
                  // La lectura previa la encontró con otro estatus: sigue abierta,
                  // con el aviso que pinta el detalle ya puesto al día.
                  (error) => {
                    if (!(error instanceof PolizaChangedError)) closeAction("delete", id);
                  },
                )
                .finally(() => rowLock.release(id));
            }}
            confirmColor="red"
          >
            <FormErrorBanner message={staleNotice("delete")} />
          </ConfirmDialog>
        )}
      </div>
    </PolizaRowActionsProvider>
  );
}
