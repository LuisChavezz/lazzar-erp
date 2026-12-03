"use client";

import { useRef, useState } from "react";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { useSession } from "next-auth/react";
import toast from "react-hot-toast";
import { DataTable, type DataTableHandle } from "@/src/components/DataTable";
import { Button } from "@/src/components/Button";
import { MainDialog } from "@/src/components/MainDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { ConfirmDialog } from "@/src/components/ConfirmDialog";
import { DocumentListFilters } from "@/src/components/DocumentListFilters";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { ConciliacionIcon } from "@/src/components/Icons";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import { DIALOG_WIDTH_FORM } from "@/src/constants/dialogWidths";
import { getStaleRowDialogNotice } from "@/src/utils/staleRowDialogNotice";
import { useStaleNoticeToast } from "@/src/hooks/useStaleNoticeToast";
import { useRowActionLock } from "@/src/hooks/useRowActionLock";
import { useDialogSession } from "@/src/hooks/useDialogSession";
import { useDialogRecord } from "@/src/hooks/useDialogRecord";
import { useGuardedQuery } from "@/src/hooks/useGuardedQuery";
import { isNotFoundError } from "@/src/utils/drfWriteErrors";
import { isInitialLoadError } from "@/src/utils/isInitialLoadError";
import { useUrlFilters } from "@/src/hooks/useUrlFilters";
import { useListExport } from "@/src/hooks/useListExport";
import { urlFiltersMatch } from "@/src/utils/urlFiltersMatch";
import { extractErrorMessage } from "@/src/utils/extractErrorMessage";
import {
  getFinanceCancelState,
  getFinanceWriteState,
  guardFinanceWrite,
} from "@/src/utils/financeWrite";
import {
  CONCILIACION_WRITE_PERMISSION_REASON,
  FINANCE_CANCEL_PERMISSION,
} from "@/src/constants/financePermissions";
import { CancelReasonDialog } from "@/src/features/document-cancellation/components/CancelReasonDialog";
import {
  cancelarConciliacionDescription,
  conciliacionCancelDialogContent,
} from "../utils/conciliacionCancelAction";
import { useBankAccounts } from "@/src/features/bank-accounts/hooks/useBankAccounts";
import { formatSaldo } from "@/src/features/bank-accounts/utils/bankAccountMoney";
import {
  CONCILIACION_DESCUADRADA_MESSAGE,
  conciliacionCuadra,
} from "../schemas/bank-reconciliation.schema";
import type {
  ConciliacionBancaria,
  ConciliacionEstatus,
  PrepararConciliacionResponse,
} from "../interfaces/bank-reconciliation.interface";
import { useConciliaciones } from "../hooks/useConciliaciones";
import {
  conciliacionDetailKey,
  conciliacionDetailOptions,
} from "../hooks/conciliacionDetailOptions";
import { CONCILIACIONES_TABLE } from "../constants/conciliacionesTable";
import { useCerrarConciliacion } from "../hooks/useCerrarConciliacion";
import { fetchFreshConciliacion } from "../hooks/fetchFreshConciliacion";
import {
  ConciliacionRowActionsProvider,
  usePendingConciliacionIds,
} from "../hooks/useConciliacionRowActions";
import {
  CONCILIACION_HEADER_FILTERS,
  getCuentaLabel,
  getColumns,
} from "./BankReconciliationColumns";
import { BankReconciliationDetailDialog } from "./BankReconciliationDetailDialog";
import PrepararConciliacionForm from "./PrepararConciliacionForm";
import { getConciliacionExportColumns } from "../utils/bankReconciliationExport";

const ROWS_LOADING = "Espera a que termine de cargar el filtro.";

/**
 * Vista de conciliaciones bancarias, con el formato de Facturación.
 *
 * Cuenta y periodo son filtros de SERVIDOR y viven en la URL
 * (`CONCILIACIONES_TABLE`, con los nombres del backend: `cuenta_bancaria`,
 * `fecha_inicio`, `fecha_fin`; la página envuelve la vista en `<Suspense>`). El
 * backend resuelve el TRASLAPE del rango con el periodo de cada conciliación.
 * Búsqueda, orden, página y el filtro de estatus del encabezado son de la tabla,
 * en memoria: el endpoint no pagina.
 *
 * A diferencia del resto de finanzas, sin cuenta Y periodo completos no se
 * consulta: la pantalla dice qué falta elegir.
 */
/**
 * Textos del aviso de una confirmación que se cerró porque su conciliación
 * cambió por fuera (otra persona la cerró o la canceló) o ya no está. Cerrar y
 * cancelar solo aplican a un `Borrador`, así que dicen por qué se cerró sin
 * invitar a repetirla. `accion` en infinitivo: "cerrar", "cancelar".
 */
const conciliacionStaleMessages = (accion: string) => ({
  gone: "La conciliación ya no está disponible. Se actualizó el listado.",
  estadoChanged: (estatus: string) =>
    `La conciliación ya está ${estatus.toLowerCase()}; ya no se puede ${accion}. Se actualizó el listado.`,
});

/**
 * Cancelar aplica a un `Borrador` y a una `Cerrada`, pero con efectos
 * distintos: si se cerró con la confirmación abierta, cancelar ahora regresaría
 * a `Pendiente` movimientos que el texto abierto no anunciaba.
 */
const CONCILIACION_CANCEL_STALE_MESSAGES = {
  gone: "La conciliación ya no está disponible. Se actualizó el listado.",
  estadoChanged: (estatus: string) =>
    estatus === "Cerrada"
      ? "La conciliación se cerró mientras confirmabas: cancelarla ahora regresaría sus movimientos a Pendiente. Se actualizó el listado."
      : `La conciliación ya está ${estatus.toLowerCase()}; ya no se puede cancelar. Se actualizó el listado.`,
};

export function BankReconciliationView() {
  // Preparar, cerrar y cancelar exigen `FINANCE_WRITE_PERMISSION` (EC-733). Sin
  // él, "+ Preparar conciliación" se oculta y las acciones del menú se muestran
  // deshabilitadas con su motivo (`CONCILIACION_WRITE_PERMISSION_REASON`).
  const { data: session, status: sessionStatus } = useSession();
  const write = getFinanceWriteState(session?.user, sessionStatus);
  const { canWrite } = write;
  // Cancelar pide además `CANCELAR-FIN-BANCOS` (nucleo-erp#1356, EC-950).
  const cancel = getFinanceCancelState(
    session?.user,
    sessionStatus,
    FINANCE_CANCEL_PERMISSION.bancos,
    CONCILIACION_WRITE_PERMISSION_REASON,
  );
  const queryClient = useQueryClient();

  // Los códecs ya validan cada valor: una cuenta que no es un entero positivo,
  // una fecha que no existe o un rango invertido llegan como ausentes.
  const { filters, setFilter, hasActiveFilters, clearFilters } =
    useUrlFilters(CONCILIACIONES_TABLE);
  const cuentaId = filters.cuenta_bancaria ?? null;
  const desde = filters.fecha_inicio;
  const hasta = filters.fecha_fin;

  const {
    bankAccounts,
    hasLoaded: hasLoadedAccounts,
    isError: isErrorAccounts,
    refetch: refetchAccounts,
  } = useBankAccounts();
  const activeAccounts = bankAccounts.filter((cuenta) => cuenta.activo);
  const cuentaLabel = (cuenta: (typeof bankAccounts)[number]) =>
    [cuenta.alias, cuenta.banco_nombre, cuenta.moneda_codigo]
      .filter(Boolean)
      .join(" · ") || `Cuenta #${cuenta.id}`;
  // La cuenta de la URL puede no estar entre las activas (dada de baja, o un
  // enlace viejo): la consulta sí corre con ella, así que el selector la
  // muestra igual, marcada como inactiva. Una que el catálogo ni siquiera trae
  // cae al `Cuenta #N` de `fallbackLabel`.
  const cuentaInactiva =
    cuentaId !== null &&
    !activeAccounts.some((cuenta) => cuenta.id === cuentaId)
      ? bankAccounts.find((cuenta) => cuenta.id === cuentaId)
      : undefined;
  const cuentaOptions = [
    ...(cuentaInactiva
      ? [
          {
            value: String(cuentaInactiva.id),
            label: `${cuentaLabel(cuentaInactiva)} (inactiva)`,
          },
        ]
      : []),
    ...activeAccounts.map((cuenta) => ({
      value: String(cuenta.id),
      label: cuentaLabel(cuenta),
    })),
  ];

  // La moneda es POR CUENTA: formatear con el MXN por defecto mentiría sobre
  // una cuenta en dólares. La fila solo trae el id, así que se resuelve aquí.
  const monedaDe = (cuentaBancariaId: number): string | null =>
    bankAccounts.find((cuenta) => cuenta.id === cuentaBancariaId)
      ?.moneda_codigo ?? null;

  // Solo se consulta con cuenta Y periodo completos: sin ellos la petición
  // traería todas las conciliaciones de la empresa, que no es lo que esta
  // pantalla quiere mostrar. Las fechas ya llegan validadas como días REALES y
  // en orden (`dateParam` + `dateRanges`), así que nunca se pide una que el
  // backend rechace con `400` (nucleo-erp#1580).
  const params =
    cuentaId !== null && desde !== undefined && hasta !== undefined
      ? { cuenta_bancaria: cuentaId, fecha_inicio: desde, fecha_fin: hasta }
      : undefined;
  const filtrosListos = params !== undefined;

  const {
    conciliaciones,
    hasLoaded,
    isLoading,
    isInitialError,
    error,
    refetch,
    isFetching,
    isPlaceholderData,
    dataUpdatedAt,
  } = useConciliaciones(params, { enabled: filtrosListos });

  /**
   * Apunta la vista a una cuenta y un periodo de una vez. Se limpia primero:
   * escribir las fechas una por una sobre el rango anterior podría invertirlo
   * a medio camino, y `useUrlFilters` no escribe un rango invertido.
   */
  const showPeriodo = (
    cuenta: number,
    inicio: string | null,
    fin: string | null,
  ) => {
    clearFilters();
    setFilter("cuenta_bancaria", cuenta);
    if (inicio) setFilter("fecha_inicio", inicio);
    if (fin) setFilter("fecha_fin", fin);
  };

  // ── Diálogos: su estado vive AQUÍ, nunca en la celda ─────────────────────
  // Una celda se desmonta al ordenar, filtrar o paginar, y cerrar o cancelar
  // cambia el `estatus`, que es justo uno de los filtros de la tabla.
  const [isFormOpen, setIsFormOpen] = useState(false);
  // Mientras `preparar` viaja, el diálogo no se puede cerrar (su "Cerrar" del
  // pie, la X o Esc): al terminar, la vista cambia el filtro de la URL y abre
  // el detalle del borrador, y eso no debe pasar con el diálogo ya cerrado. El
  // candado se toma al ENVIAR, antes de la validación asíncrona de TanStack
  // Form (ver `usePrepararConciliacionForm`), y se lee en el handler: el estado
  // de la mutación llegaba tarde y dejaba cerrar en ese hueco.
  const prepararSubmitLockRef = useRef(false);
  const [openDetailId, setOpenDetailId] = useState<number | null>(null);
  const [cerrarTargetId, setCerrarTargetId] = useState<number | null>(null);
  const [cancelarTargetId, setCancelarTargetId] = useState<number | null>(null);
  // Estatus REAL de la conciliación a cancelar, leído del servidor al abrir la
  // confirmación (`verificarCancelar`; al confirmar lo relee la acción,
  // `conciliacionCancelDialogContent`): el listado puede
  // tener hasta 15 minutos. `cambio` = difiere del que mostraba el listado, y el
  // texto lo dice para que se confirme con conocimiento de causa.
  const [cancelarVerificado, setCancelarVerificado] = useState<{
    id: number;
    estatus: ConciliacionEstatus;
    cambio: boolean;
  } | null>(null);
  const [cancelarVerificando, setCancelarVerificando] = useState(false);
  // El estatus que describe AHORA el diálogo de cancelar, para la acción: se
  // escribe al abrir y al verificar (en handlers, nunca en render) y lo lee el
  // `run` justo antes del POST, sin remontar el diálogo.
  const cancelarEstatusRef = useRef<ConciliacionEstatus | null>(null);

  // `mutateAsync` y no `mutate`: cada confirmación se cierra sobre la PROMESA de
  // SU llamada. Los callbacks por llamada de `mutate` solo corren para la
  // última del observer, así que con dos filas en vuelo el cierre de la
  // primera se perdería.
  const { mutateAsync: cerrarAsync } = useCerrarConciliacion();
  // Cierres y cancelaciones en vuelo POR CONCILIACIÓN, leídos de la
  // MutationCache: `isPending` de cada hook solo recuerda su última llamada.
  const busyIds = usePendingConciliacionIds();
  // Candado SÍNCRONO por fila (`useRowActionLock`): el "en vuelo" de la
  // MutationCache (`busyIds`) llega en un render posterior, así que el segundo
  // clic de un doble clic lo encontraría libre y mandaría otra petición. La ref
  // del candado ya está tomada en ese segundo clic.
  const rowLock = useRowActionLock();
  const isBusy = (id: number | null) =>
    id !== null && (busyIds.includes(id) || rowLock.isPending(id));

  /** Aviso del diálogo de fila que se cerró por un cambio externo (toast desde un efecto). */
  const setStaleNotice = useStaleNoticeToast();

  // Sin cuenta o sin periodo no se consulta: el vacío dice qué falta elegir.
  const emptyMessage =
    cuentaId === null && (desde === undefined || hasta === undefined)
      ? "Elige una cuenta bancaria y un periodo (desde y hasta) para ver sus conciliaciones."
      : cuentaId === null
        ? "Elige una cuenta bancaria para ver sus conciliaciones."
        : !filtrosListos
          ? "Elige el periodo (desde y hasta) para ver las conciliaciones de esta cuenta."
          : "No hay conciliaciones de esta cuenta que se crucen con el periodo elegido.";

  // Callbacks y "en vuelo" van por `ConciliacionRowActionsProvider` (sin
  // `useMemo`/`useCallback`: el React Compiler memoiza el componente). Las
  // opciones del filtro de estatus se arman con las filas cargadas.
  const columns = withHeaderFilters(
    getColumns(monedaDe),
    conciliaciones,
    CONCILIACION_HEADER_FILTERS,
  );

  // Excel/PDF: EXACTAMENTE las filas que deja ver la tabla (estatus, búsqueda
  // y orden), y solo si son las de la cuenta y el periodo vigentes: no mientras
  // se ven las del filtro anterior (`isPlaceholderData`), y la URL se revisa
  // aparte porque cambia un instante antes que este render. Sin el catálogo de
  // cuentas la moneda saldría vacía: se espera a que cargue y, si falló, el clic
  // dice por qué y lo vuelve a pedir (como `PolizaList` con las sucursales).
  const tableRef = useRef<DataTableHandle<ConciliacionBancaria>>(null);
  const listReady = filtrosListos && hasLoaded && !isPlaceholderData;
  const { exportCsv, exportPdf } = useListExport({
    getRows: () => {
      if (
        !listReady ||
        !urlFiltersMatch(CONCILIACIONES_TABLE, filters, window.location.search)
      ) {
        throw new Error(
          "Las conciliaciones aún se están actualizando. Intenta de nuevo.",
        );
      }
      if (!hasLoadedAccounts) {
        if (!isErrorAccounts) {
          throw new Error(
            "Las cuentas bancarias aún se están cargando. Intenta de nuevo.",
          );
        }
        void refetchAccounts();
        throw new Error(
          "No se pudieron cargar las cuentas bancarias: el archivo saldría sin moneda. Se volvieron a pedir; intenta de nuevo.",
        );
      }
      return tableRef.current?.getFilteredRows() ?? [];
    },
    columns: getConciliacionExportColumns(monedaDe),
    title: "Conciliaciones bancarias",
    brand: "ERP LAZZAR · Finanzas",
    fileName: "conciliaciones-bancarias",
    summary: (exported) =>
      `${exported.length} conciliaci${exported.length === 1 ? "ón" : "ones"}`,
  });

  const findById = (id: number | null) =>
    id !== null ? (conciliaciones.find((c) => c.id === id) ?? null) : null;

  // "Asentada" = sin petición en vuelo, con datos, y que esos datos sean los del
  // filtro ACTUAL (no el `placeholderData` del anterior mientras llega el nuevo).
  const listaAsentada = !isFetching && hasLoaded && !isPlaceholderData;

  // ── Detalle ──────────────────────────────────────────────────────────────
  // Su estado sale de SU consulta (`conciliacionDetailOptions`), no de la lista:
  // con filtros de servidor la lista puede no traer la conciliación (otro
  // periodo, o el del filtro anterior mientras llega el nuevo). La fila solo lo
  // abre al instante; sin fila (recién preparada, o abierta desde la tarjeta de
  // conflicto del alta) se abre en cuanto responde el retrieve. Se cierra solo
  // con un `404` de ESTA apertura, nunca porque la lista no la incluya.
  const { record: detailConciliacion, isGone: isDetailGone } = useDialogRecord(
    openDetailId,
    {
      options: conciliacionDetailOptions(openDetailId),
      row: findById(openDetailId) ?? undefined,
      rowUpdatedAt: dataUpdatedAt,
      toastId: "conciliacion-dialog-refetch-error",
    },
  );
  const isRereadingDetail =
    useIsFetching({
      queryKey: conciliacionDetailKey(openDetailId),
      exact: true,
    }) > 0;
  // Sin fila con qué abrir (recién preparada, o abierta desde la tarjeta de
  // conflicto), un fallo del retrieve que NO es `404` dejaría el id puesto sin
  // diálogo, y una relectura exitosa posterior lo abriría de la nada. Se lee el
  // error de la MISMA consulta (otro observador, sin toast propio): si nunca
  // cargó y el diálogo no tiene nada que mostrar, se suelta el id y se avisa.
  // Se mira `detailConciliacion`, no la lista: la fila puede llegar a la lista
  // DESPUÉS de abrir, y `useDialogRecord` solo usa la fila que había al abrir.
  const { isInitialError: isDetailInitialError } = useGuardedQuery(
    conciliacionDetailOptions(openDetailId),
    {
      toastId: "conciliacion-detail-open-error",
      silent: true,
      isDefinitiveError: isNotFoundError,
    },
  );
  if (
    isDetailInitialError &&
    openDetailId !== null &&
    detailConciliacion === undefined &&
    !isRereadingDetail
  ) {
    setOpenDetailId(null);
    setStaleNotice({
      key: `conciliacion-detail-error-${openDetailId}`,
      message:
        "No se pudo abrir el detalle de la conciliación. Intenta de nuevo.",
    });
  }
  if (isDetailGone && openDetailId !== null && !isRereadingDetail) {
    setOpenDetailId(null);
    setStaleNotice({
      key: `conciliacion-detail-gone-${openDetailId}`,
      message: "La conciliación ya no está disponible.",
    });
  }

  const cerrarConciliacionTarget = findById(cerrarTargetId);
  // La conciliación tal como estaba al ABRIR la cancelación (`useDialogSession`).
  // Su efecto depende del estatus (un `Borrador` solo se cancela; una `Cerrada`
  // regresa además sus movimientos a `Pendiente`), y el que manda es el
  // VERIFICADO contra el servidor (`cancelarVerificado`), no el del listado:
  // texto, optimismo y aviso salen de él. Si cambia por fuera con la
  // confirmación abierta, el aviso de abajo la cierra.
  const cancelarSession = useDialogSession(
    cancelarTargetId !== null,
    findById(cancelarTargetId),
  );
  const cancelarSnapshot = cancelarSession.snapshot;
  const cancelarVerificadoVigente =
    cancelarSnapshot !== null && cancelarVerificado?.id === cancelarSnapshot.id
      ? cancelarVerificado
      : null;
  const cancelarEstatus =
    cancelarVerificadoVigente?.estatus ?? cancelarSnapshot?.estatus ?? null;

  // Cerrar se ofrece sobre un `Borrador`; cancelar, sobre el estatus que la
  // conciliación tenía al abrir (`Borrador` o `Cerrada`). Si la lista ASENTADA
  // muestra que la conciliación de la confirmación abierta cambió de estatus
  // (otra persona la cerró o la canceló) o ya no está, se cierra con aviso:
  // confirmar dispararía una acción que ya no aplica o con otro efecto. Mientras
  // el filtro cambia no se decide (la fila puede faltar solo porque el listado es
  // el anterior), ni mientras la acción PROPIA está en vuelo: la cierra su
  // `finally`.
  const staleCerrar = getStaleRowDialogNotice({
    resource: "conciliacion-cerrar",
    targetId: listaAsentada ? cerrarTargetId : null,
    target: cerrarConciliacionTarget,
    statusField: "estatus",
    expectedEstado: "Borrador",
    isBusy: isBusy(cerrarTargetId),
    messages: conciliacionStaleMessages("cerrar"),
  });
  if (staleCerrar) {
    setCerrarTargetId(null);
    setStaleNotice(staleCerrar);
  }
  const staleCancelar =
    cancelarTargetId !== null &&
    cancelarEstatus !== null &&
    getStaleRowDialogNotice({
      resource: "conciliacion-cancelar",
      targetId: listaAsentada ? cancelarTargetId : null,
      target: findById(cancelarTargetId),
      statusField: "estatus",
      expectedEstado: cancelarEstatus,
      isBusy: isBusy(cancelarTargetId) || cancelarVerificando,
      messages: CONCILIACION_CANCEL_STALE_MESSAGES,
    });
  if (staleCancelar) {
    setCancelarTargetId(null);
    setStaleNotice(staleCancelar);
  }

  /**
   * Apunta la vista a la cuenta y el periodo de una conciliación y abre su
   * detalle, sin esperar a que el listado cambie de filtro: el detalle lee su
   * propia consulta.
   */
  const openDetailInPeriodo = (conciliacion: {
    id: number;
    cuenta_bancaria: number;
    fecha_inicio: string | null;
    fecha_final: string | null;
  }) => {
    showPeriodo(
      conciliacion.cuenta_bancaria,
      conciliacion.fecha_inicio,
      conciliacion.fecha_final,
    );
    setIsFormOpen(false);
    setOpenDetailId(conciliacion.id);
  };

  // El menú ya deshabilita las escrituras sin el permiso; se repite aquí por si
  // la sesión cambió entre pintarlo y seleccionar.
  const guardWrite = () =>
    guardFinanceWrite(write, CONCILIACION_WRITE_PERMISSION_REASON);

  /** Tras preparar: se aterriza en el detalle del borrador preparado. */
  const handlePrepared = (resultado: PrepararConciliacionResponse) =>
    openDetailInPeriodo({
      ...resultado,
      cuenta_bancaria: resultado.cuenta_bancaria.id,
    });

  const handleCerrar = (conciliacion: ConciliacionBancaria) => {
    if (guardWrite()) setCerrarTargetId(conciliacion.id);
  };
  /**
   * Lee del servidor el estatus real de la conciliación a cancelar
   * (`fetchFreshConciliacion`, que también pone esa fila en el listado) y lo
   * fija como el de la confirmación si todavía se puede cancelar (`Borrador`
   * o `Cerrada`), marcando si difiere de `esperado`. Devuelve ese estatus, o
   * `null` si no se pudo leer o ya no existe. Si ya está `Cancelada`, o ya no
   * existe, no se fija nada: el aviso de confirmación desfasada la cierra.
   */
  const verificarCancelar = async (
    id: number,
    esperado: ConciliacionEstatus,
  ): Promise<ConciliacionEstatus | null> => {
    setCancelarVerificando(true);
    try {
      const fresh = await fetchFreshConciliacion(queryClient, id);
      if (fresh.kind === "error") {
        toast.error(
          "No se pudo verificar el estado de la conciliación. Intenta de nuevo.",
        );
        return null;
      }
      if (fresh.kind === "gone") return null;
      const real = fresh.conciliacion.estatus;
      if (real === "Borrador" || real === "Cerrada") {
        setCancelarVerificado({ id, estatus: real, cambio: real !== esperado });
        cancelarEstatusRef.current = real;
      }
      return real;
    } finally {
      setCancelarVerificando(false);
    }
  };

  /**
   * Una acción del menú de FILA, que no procede mientras se ven las filas del
   * filtro anterior. `rowsInert` no basta: un menú ya abierto vive en un portal.
   */
  const fromRow =
    (run: (conciliacion: ConciliacionBancaria) => void) =>
    (conciliacion: ConciliacionBancaria) => {
      if (isPlaceholderData)
        toast.error(ROWS_LOADING, { id: "conciliacion-rows-loading" });
      else run(conciliacion);
    };

  const handleCancelar = (conciliacion: ConciliacionBancaria) => {
    if (!guardFinanceWrite(cancel, cancel.reason)) return;
    setCancelarVerificado(null);
    cancelarEstatusRef.current = conciliacion.estatus;
    setCancelarTargetId(conciliacion.id);
    void verificarCancelar(conciliacion.id, conciliacion.estatus);
  };

  return (
    <ConciliacionRowActionsProvider
      value={{
        onViewDetail: fromRow((conciliacion) =>
          setOpenDetailId(conciliacion.id),
        ),
        onCerrar: fromRow(handleCerrar),
        onCancelar: fromRow(handleCancelar),
        busyIds,
        write,
        cancel,
      }}
    >
      <div className="flex flex-col space-y-3">
        {/* La cuenta va en el campo de la contraparte: es la entidad por la que
          se filtra. Sus opciones salen del CATÁLOGO de cuentas (activas, más la
          de la URL si está inactiva), no de las filas: sin cuenta no hay filas. */}
        <DocumentListFilters
          tercero={{
            name: "cuenta_bancaria",
            label: "Cuenta bancaria",
            allLabel: "Seleccionar cuenta...",
            value: filters.cuenta_bancaria,
            options: cuentaOptions,
            isLoading: !hasLoadedAccounts && !isErrorAccounts,
            // Solo si las cuentas NUNCA cargaron: un refetch fallido conserva
            // las opciones (el hook avisa por toast).
            optionsError: isInitialLoadError(isErrorAccounts, hasLoadedAccounts)
              ? "No se pudieron cargar las cuentas bancarias."
              : undefined,
            fallbackLabel: (id) => `Cuenta #${id}`,
            onChange: (id) => setFilter("cuenta_bancaria", id),
          }}
          dates={{
            from: desde,
            to: hasta,
            onFromChange: (value) => setFilter("fecha_inicio", value),
            onToChange: (value) => setFilter("fecha_fin", value),
            fromLabel: "Periodo desde",
            toLabel: "Periodo hasta",
          }}
          hasActiveFilters={hasActiveFilters}
          onClear={clearFilters}
        />

        {/* Alto FIJO: la página hace scroll. */}
        <div className="h-[44rem] flex flex-col">
          <DataTable
            ref={tableRef}
            columns={columns}
            data={conciliaciones}
            // Las del filtro anterior ya no se actualizan: no se actúa sobre ellas.
            rowsInert={isPlaceholderData}
            searchPlaceholder="Buscar por cuenta o periodo..."
            fillHeight
            onRefetch={refetch}
            // La primera carga de un filtro ya la indican las filas atenuadas: no
            // desactiva "Actualizar datos".
            isRefetching={isFetching && !isPlaceholderData}
            emptyMessage={emptyMessage}
            isLoading={isLoading}
            isError={isInitialError}
            errorTitle="Error al cargar las conciliaciones"
            errorMessage={extractErrorMessage(
              error,
              "No se pudo cargar la información.",
            )}
            onErrorRetry={refetch}
            loadingAriaLabel="Cargando las conciliaciones bancarias"
            getRowId={(row) => String(row.id)}
            // Cambiar de cuenta o de periodo vuelve a la página 1 sin perder orden,
            // búsqueda ni columnas.
            paginationResetKey={JSON.stringify([
              filters,
              conciliaciones.length,
            ])}
            // Sin permiso de escritura no hay alta: el botón se oculta.
            actionButton={
              <div className="flex items-center gap-2 shrink-0">
                <ListExportButtons
                  subject="conciliaciones"
                  // Con el catálogo fallido queda activo: el clic dice por qué no
                  // exporta y lo vuelve a pedir.
                  disabled={
                    !listReady || (!hasLoadedAccounts && !isErrorAccounts)
                  }
                  onExcel={() => void exportCsv()}
                  onPdf={() => void exportPdf()}
                />
                {canWrite && (
                  <MainDialog
                    title={
                      <DialogHeader
                        title="Preparar Conciliación"
                        subtitle="Cuenta, periodo y saldo del estado de cuenta"
                        statusColor="indigo"
                        icon={ConciliacionIcon}
                      />
                    }
                    open={isFormOpen}
                    onOpenChange={(open) => {
                      if (!open && prepararSubmitLockRef.current) return;
                      setIsFormOpen(open);
                    }}
                    maxWidth={DIALOG_WIDTH_FORM}
                    trigger={
                      <Button
                        variant="primary"
                        rounded="full"
                        onClick={() => setIsFormOpen(true)}
                        className="hover:scale-105 active:scale-95"
                      >
                        + Preparar conciliación
                      </Button>
                    }
                  >
                    {/* Se remonta al reabrir: los valores iniciales se leen de cero sin
                  un `form.reset` en efecto. */}
                    {isFormOpen && (
                      <PrepararConciliacionForm
                        onPrepared={handlePrepared}
                        // La conciliación cerrada ya viene completa de la consulta de
                        // solapamiento: se fija ese objeto en vez de ir a buscar la fila
                        // a un listado que todavía muestra otro periodo.
                        onOpenExisting={openDetailInPeriodo}
                        submitLockRef={prepararSubmitLockRef}
                      />
                    )}
                  </MainDialog>
                )}
              </div>
            }
          />
        </div>

        {detailConciliacion && (
          <BankReconciliationDetailDialog
            conciliacion={detailConciliacion}
            monedaCodigo={monedaDe(detailConciliacion.cuenta_bancaria)}
            open={true}
            onOpenChange={(open) => {
              if (!open) {
                setOpenDetailId(null);
              }
            }}
          />
        )}

        {cerrarConciliacionTarget && (
          <ConfirmDialog
            open={true}
            // En vuelo queda abierta y bloqueada (ver `guardClose`).
            {...rowLock.guardClose(
              cerrarTargetId,
              () => setCerrarTargetId(null),
              isBusy(cerrarTargetId),
            )}
            title="Cerrar Conciliación"
            description={
              conciliacionCuadra(cerrarConciliacionTarget.diferencia)
                ? `¿Deseas cerrar la conciliación de ${getCuentaLabel(
                    cerrarConciliacionTarget,
                  )}? Los movimientos del periodo quedarán marcados como Conciliado y la conciliación ya no admitirá cambios.`
                : `${CONCILIACION_DESCUADRADA_MESSAGE} Diferencia actual: ${formatSaldo(
                    cerrarConciliacionTarget.diferencia,
                    monedaDe(cerrarConciliacionTarget.cuenta_bancaria),
                  )}.`
            }
            confirmText={
              isBusy(cerrarTargetId) ? "Cerrando..." : "Cerrar conciliación"
            }
            cancelText="Volver"
            // `closeOnConfirm={false}`: el diálogo sigue abierto, con "Cerrando...",
            // hasta que la petición y su refetch terminan; lo cierra el `finally`.
            closeOnConfirm={false}
            onConfirm={() => {
              const id = cerrarConciliacionTarget.id;
              // Una conciliación ya en vuelo no se vuelve a mandar (doble clic, o
              // reabrir tras "Volver" mientras su cierre sigue pendiente).
              if (isBusy(id) || !rowLock.acquire(id)) return;
              cerrarAsync(id)
                // El hook ya avisó del error con su toast; aquí solo se evita el
                // rechazo no manejado de la promesa.
                .catch(() => {})
                // Solo cierra SU confirmación: si mientras tanto se abrió la de
                // otra conciliación, esa no se toca.
                .finally(() => {
                  rowLock.release(id);
                  setCerrarTargetId((current) =>
                    current === id ? null : current,
                  );
                });
            }}
            // `ConfirmDialog` usa la paleta de Radix: "green", no "emerald".
            confirmColor="green"
          />
        )}

        {/* Cancelar con el motivo obligatorio (EC-950). El texto sale del estatus
          VERIFICADO al abrir (`verificarCancelar`); si el servidor dijo otro que el
          listado, solo cambia la descripción (`liveDescription`): el diálogo NO se
          vuelve a montar y el motivo escrito se conserva. Justo antes del POST la
          acción relee el estatus y no cancela si ya no es el descrito. */}
        {cancelarSnapshot && (
          <CancelReasonDialog
            content={conciliacionCancelDialogContent(queryClient, {
              id: cancelarSnapshot.id,
              cuenta: getCuentaLabel(cancelarSnapshot),
              estatus: cancelarEstatus ?? cancelarSnapshot.estatus,
              cambio: cancelarVerificadoVigente?.cambio ?? false,
              expectedEstatus: () =>
                cancelarEstatusRef.current ?? cancelarSnapshot.estatus,
            })}
            liveDescription={cancelarConciliacionDescription(
              getCuentaLabel(cancelarSnapshot),
              cancelarEstatus ?? cancelarSnapshot.estatus,
              cancelarVerificadoVigente?.cambio ?? false,
            )}
            open={cancelarTargetId !== null}
            onOpenChange={(open) => {
              if (!open) setCancelarTargetId(null);
            }}
          />
        )}

        {/* El catálogo de cuentas alimenta el selector y la moneda de cada
          importe; si no cargó, se avisa en vez de mostrar saldos con la moneda
          equivocada. */}
        {hasLoadedAccounts && activeAccounts.length === 0 && (
          <p className="shrink-0 text-xs text-amber-600 dark:text-amber-400">
            No hay cuentas bancarias activas: registra una antes de conciliar.
          </p>
        )}
      </div>
    </ConciliacionRowActionsProvider>
  );
}
