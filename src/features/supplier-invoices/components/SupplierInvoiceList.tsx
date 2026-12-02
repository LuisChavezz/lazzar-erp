"use client";

import { useEffect, useId, useRef, useState, type ChangeEvent } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useIsMutating, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { DataTable, type DataTableHandle } from "@/src/components/DataTable";
import { DocumentListFilters } from "@/src/components/DocumentListFilters";
import { ListExportButtons } from "@/src/components/ListExportButtons";
import { Button } from "@/src/components/Button";
import { MainDialog } from "@/src/components/MainDialog";
import { DialogHeader } from "@/src/components/DialogHeader";
import { ConfirmDialog } from "@/src/components/ConfirmDialog";
import { Loader } from "@/src/components/Loader";
import { FacturaProveedorIcon } from "@/src/components/Icons";
import { withHeaderFilters } from "@/src/components/withHeaderFilters";
import { useListExport } from "@/src/hooks/useListExport";
import { useRowActionLock } from "@/src/hooks/useRowActionLock";
import { usePendingRecordIds } from "@/src/hooks/usePendingRecordIds";
import { useUrlFilters } from "@/src/hooks/useUrlFilters";
import { DIALOG_WIDTH_FORM, DIALOG_WIDTH_SECTIONED_FORM } from "@/src/constants/dialogWidths";
import { buildDistinctFilterOptions } from "@/src/utils/columnFilterOptions";
import { listErrorMessage } from "@/src/utils/listErrorMessage";
import { urlFiltersMatch } from "@/src/utils/urlFiltersMatch";
import {
  financeWriteBlock,
  getFinanceCancelState,
  getFinanceWriteState,
  guardFinanceWrite,
} from "@/src/utils/financeWrite";
import { FINANCE_CANCEL_PERMISSION, FINANCE_WRITE_PERMISSION_REASON } from "@/src/constants/financePermissions";
import { CancelReasonDialogFor } from "@/src/features/document-cancellation/components/CancelReasonDialog";
import {
  cancelSupplierInvoiceMutationKey,
  supplierInvoiceCancelDialogContent,
  supplierInvoiceRemoval,
} from "../utils/supplierInvoiceCancelAction";
import { deleteSupplierInvoiceMutationKey, useDeleteSupplierInvoice } from "../hooks/useDeleteSupplierInvoice";
import { getStaleRowDialogNotice } from "@/src/utils/staleRowDialogNotice";
import { useStaleNoticeToast } from "@/src/hooks/useStaleNoticeToast";
import {
  motivoBloqueoRegistro,
  toastIdBloqueoRegistro,
} from "../schemas/supplier-invoice.schema";
import type {
  FacturaProveedorBase,
  FacturaProveedorLigera,
  FacturaProveedorRegistro,
} from "../interfaces/supplier-invoice.interface";
import { SUPPLIER_INVOICES_TABLE } from "../constants/supplierInvoicesTable";
import { supplierInvoicesListKey, useSupplierInvoices } from "../hooks/useSupplierInvoices";
import { useSupplierInvoiceDialogRecord } from "../hooks/useSupplierInvoiceDetail";
import {
  parseSupplierInvoicesFactura,
  SUPPLIER_INVOICE_OPEN_PARAM,
  withoutSupplierInvoiceOpenParam,
} from "../utils/supplierInvoicesListQuery";
import {
  updateSupplierInvoiceMutationKey,
  useUpdateSupplierInvoice,
} from "../hooks/useUpdateSupplierInvoice";
import { useUploadSupplierInvoicePdf } from "../hooks/useUploadSupplierInvoicePdf";
import { useDownloadSupplierInvoiceMergedPdf } from "../hooks/useDownloadSupplierInvoiceMergedPdf";
import {
  SupplierInvoiceRowActionsProvider,
  usePendingSupplierInvoicePdfIds,
} from "../hooks/useSupplierInvoiceRowActions";
import { SUPPLIER_INVOICE_PDF_ACCEPT } from "../constants/supplierInvoicePdf";
import { validateSupplierInvoicePdf } from "../utils/validateSupplierInvoicePdf";
import {
  canDownloadMergedPdf,
  isFacturaMaquila,
  supplierInvoicePartidasCount,
} from "../utils/supplierInvoiceLabels";
import { SUPPLIER_INVOICE_EXPORT_COLUMNS, supplierInvoiceFolioLabel } from "../utils/supplierInvoiceExport";
import { getColumns, getSupplierInvoiceHeaderFilters } from "./SupplierInvoiceColumns";
import { SupplierInvoiceDetailDialog } from "./SupplierInvoiceDetailDialog";
import SupplierInvoiceForm from "./SupplierInvoiceForm";
import SupplierInvoiceEditForm from "./SupplierInvoiceEditForm";

/** Prefijo de todo lo de facturas de proveedor en caché: listas y detalle. */
const SUPPLIER_INVOICES_KEY = ["facturas-proveedor"];

const ROWS_LOADING = "Espera a que termine de cargar el filtro.";
const OPTIONS_ERROR = "No se pudieron cargar las opciones. Usa «Actualizar datos».";

/**
 * Textos del aviso de una confirmación (registrar, cancelar, eliminar) que se
 * cerró porque su factura cambió por fuera.
 */
const SUPPLIER_INVOICE_STALE_MESSAGES = {
  gone: "La factura ya no está disponible. Se actualizó el listado.",
  estadoChanged: (estatus: string) =>
    `La factura cambió a ${estatus.toLowerCase()} y la acción ya no aplica. Se actualizó el listado.`,
};

/** Textos del aviso de la EDICIÓN cerrada: nombran la factura y dónde consultarla. */
const editStaleMessages = (etiqueta: string) => ({
  gone: `La factura ${etiqueta} ya no está disponible y no se puede editar.`,
  estadoChanged: (estatus: string) =>
    `La factura ${etiqueta} cambió a ${estatus.toLowerCase()} y ya no se puede editar. Ábrela con "Ver detalle" para consultarla.`,
});

/**
 * Por qué no se puede registrar la factura. Cuenta las partidas con lo que se
 * tenga (las del detalle o `num_partidas` de la fila ligera, EC-1015); sin
 * ninguna de las dos se toma como cero, que bloquea: nunca se registra a ciegas.
 */
const bloqueoDe = (factura: FacturaProveedorRegistro) =>
  motivoBloqueoRegistro({ ...factura, num_partidas: supplierInvoicePartidasCount(factura) ?? 0 });

/**
 * Listado de facturas de proveedor, con el formato de Facturación (EC-1010,
 * molde de CxP). Abre con TODOS los proveedores usando el listado ligero
 * (`?ligero=1`, EC-1015). Fechas de emisión, proveedor y responsable filtran en
 * el SERVIDOR y viven en la URL (`SUPPLIER_INVOICES_TABLE`; la página envuelve
 * la lista en `<Suspense>`), igual que la SM (`?salida_maquila=`, la pone su
 * detalle y se quita con su chip). La búsqueda, el orden, la página y los
 * filtros de encabezado (estatus y PDF) son de la tabla, en memoria.
 *
 * Los diálogos leen la factura de su DETALLE (`useSupplierInvoiceDialogRecord`,
 * EC-1003), no de las listas: con filtros, una lista puede no traerla o seguir
 * mostrando las filas del filtro anterior, y solo el detalle trae las partidas.
 * Por eso `?factura=` (CxP, detalle de la SM) abre el detalle por id, sin
 * necesitar otro filtro; al cerrarlo se quita de la URL.
 */
export default function SupplierInvoiceList() {
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { filters, setFilter, hasActiveFilters } = useUrlFilters(SUPPLIER_INVOICES_TABLE);
  const {
    facturas,
    dataUpdatedAt,
    hasLoaded,
    isLoading,
    isFetching,
    isPlaceholderData,
    isInitialError,
    error,
    refetch,
  } = useSupplierInvoices(filters);
  // El listado COMPLETO (sin filtros; sin filtros activos es la misma consulta de
  // arriba). De él salen las opciones de la barra y de los encabezados, que así
  // no se reducen al filtrar.
  const {
    facturas: allFacturas,
    dataUpdatedAt: allUpdatedAt,
    isLoading: isLoadingAll,
    isFetching: isFetchingAll,
    isInitialError: isErrorAll,
    refetch: refetchAll,
  } = useSupplierInvoices();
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

  // Toda escritura de facturas de proveedor exige `FINANCE_WRITE_PERMISSION`
  // (EC-733). Sin él, "+ Nueva factura" se oculta y las acciones del menú y del
  // detalle se muestran deshabilitadas con su motivo.
  const { data: session, status: sessionStatus } = useSession();
  const write = getFinanceWriteState(session?.user, sessionStatus);
  const { canWrite } = write;
  // Cancelar una `Registrada` pide además `CANCELAR-FIN-PAGOS` (nucleo-erp#1356, EC-950).
  const cancel = getFinanceCancelState(session?.user, sessionStatus, FINANCE_CANCEL_PERMISSION.pagos);
  const { mutateAsync: deleteAsync } = useDeleteSupplierInvoice();
  // `mutateAsync`, no `mutate`: el candado se libera sobre la PROMESA de cada
  // llamada. Sin `onServerError`: una acción de fila se queda con el toast del hook.
  const { mutateAsync: updateAsync } = useUpdateSupplierInvoice();

  const [isFormOpen, setIsFormOpen] = useState(false);
  // Estado de TODOS los diálogos en la vista, nunca en la celda: una celda se
  // desmonta al ordenar, filtrar o paginar, y registrar/cancelar cambian el
  // `estatus`, que es un filtro de la tabla.
  // Arranca con la factura de `?factura=` (CxP, detalle de la SM), si la hay.
  const [openDetailId, setOpenDetailId] = useState<number | null>(() =>
    parseSupplierInvoicesFactura(searchParams.get(SUPPLIER_INVOICE_OPEN_PARAM)),
  );
  const [registrarTargetId, setRegistrarTargetId] = useState<number | null>(null);
  // "Cancelar factura" (una `Registrada`, con motivo) y "Eliminar borrador"
  // (un `Borrador`, `DELETE`): EC-950.
  const [cancelTargetId, setCancelTargetId] = useState<number | null>(null);
  const [deleteTargetId, setDeleteTargetId] = useState<number | null>(null);
  /**
   * La edición guarda una FOTO de la factura al abrir, no solo el id: el
   * formulario inicializa sus valores con ella, y si leyera la factura viva un
   * refetch mientras el usuario escribe cambiaría sus valores a media captura.
   */
  const [editTarget, setEditTarget] = useState<FacturaProveedorRegistro | null>(null);
  /** Factura con PDF cuyo reemplazo espera confirmación. */
  const [replacePdfTargetId, setReplacePdfTargetId] = useState<number | null>(null);
  /** Aviso del diálogo de fila que se cerró por un cambio externo (toast desde un efecto). */
  const setStaleNotice = useStaleNoticeToast();

  /** Cierra el detalle y, si lo abrió `?factura=`, lo quita de la URL (recargar no lo reabre). */
  const closeDetail = () => {
    setOpenDetailId(null);
    if (new URLSearchParams(window.location.search).has(SUPPLIER_INVOICE_OPEN_PARAM)) {
      window.history.replaceState(null, "", `${pathname}${withoutSupplierInvoiceOpenParam(window.location.search)}`);
    }
  };

  // La factura del diálogo abierto. El detalle y el reemplazo de su PDF pueden
  // convivir, pero siempre son la MISMA factura (el reemplazo sale del detalle);
  // los demás salen del menú de una fila, de uno en uno.
  const dialogId =
    openDetailId ??
    editTarget?.id ??
    registrarTargetId ??
    cancelTargetId ??
    deleteTargetId ??
    replacePdfTargetId ??
    null;
  const dialogRow =
    dialogId === null
      ? undefined
      : (facturas.find((f) => f.id === dialogId) ?? allFacturas.find((f) => f.id === dialogId));
  const {
    factura: dialogFactura,
    isGone,
    isDetailError,
    retryDetail,
  } = useSupplierInvoiceDialogRecord(dialogId, {
    row: dialogRow,
    updatedAt: dialogRow === undefined ? 0 : facturas.includes(dialogRow) ? dataUpdatedAt : allUpdatedAt,
  });

  /** La factura del diálogo abierto o, si no es esa, su fila. */
  const findFactura = (id: number | null): FacturaProveedorRegistro | null => {
    if (id === null) return null;
    if (dialogFactura?.id === id) return dialogFactura;
    return facturas.find((f) => f.id === id) ?? null;
  };

  // UN candado por fila, COMPARTIDO por registrar, cancelar y eliminar: una
  // factura tiene como máximo una acción que muta en vuelo. Registrar genera una
  // CxP: un doble clic tampoco debe disparar dos.
  const rowLock = useRowActionLock();
  // Escrituras en vuelo por factura, leídas de la `MutationCache`: las
  // confirmaciones quedan ocupadas aunque la vista se haya remontado.
  const pendingUpdateIds = usePendingRecordIds(updateSupplierInvoiceMutationKey);
  const pendingCancelIds = usePendingRecordIds(cancelSupplierInvoiceMutationKey);
  const pendingDeleteIds = usePendingRecordIds(deleteSupplierInvoiceMutationKey);

  /**
   * `true` —con aviso— si la fila ya tiene una acción en vuelo. Se consulta al
   * ABRIR una confirmación, para que la otra acción ni siquiera se ofrezca.
   */
  const accionEnCurso = (id: number): boolean => {
    if (!rowLock.isPending(id)) return false;
    toast.error("Ya hay una acción en curso para esta factura. Espera a que termine.", {
      id: `accion-en-curso-${id}`,
    });
    return true;
  };

  // El menú y el detalle ya deshabilitan las escrituras sin el permiso; se
  // repite aquí por si la sesión cambió entre pintarlos y seleccionar.
  const guardWrite = () => guardFinanceWrite(write, FINANCE_WRITE_PERMISSION_REASON);

  const handleEdit = (id: number) => {
    if (!guardWrite()) return;
    const factura = findFactura(id);
    // Solo borradores: una factura registrada o cancelada se consulta, no se edita.
    if (factura?.estatus === "Borrador") setEditTarget(factura);
  };

  /**
   * Registrar desde el listado — el camino que no pasa por un formulario. La
   * regla se evalúa con `motivoBloqueoRegistro` (la MISMA que la edición y el
   * alta): si falta algo se corta ANTES de abrir la confirmación y el PATCH
   * nunca sale.
   */
  const handleRegistrar = (id: number) => {
    if (!guardWrite()) return;
    const factura = findFactura(id);
    if (!factura || factura.estatus !== "Borrador") return;
    if (accionEnCurso(id)) return;
    const bloqueo = bloqueoDe(factura);
    if (bloqueo) {
      // Un solo aviso con el motivo más grave. El `id` fijo por factura evita
      // que clics repetidos apilen toasts iguales.
      toast.error(bloqueo.mensaje, { id: toastIdBloqueoRegistro(id), duration: 9000 });
      return;
    }
    toast.dismiss(toastIdBloqueoRegistro(id));
    setRegistrarTargetId(id);
  };

  const handleCancel = (id: number) => {
    if (!guardFinanceWrite(cancel, cancel.reason)) return;
    const factura = findFactura(id);
    if (!factura || supplierInvoiceRemoval(factura.estatus) !== "cancel" || accionEnCurso(id)) return;
    setCancelTargetId(id);
  };

  const handleDelete = (id: number) => {
    if (!guardWrite()) return;
    const factura = findFactura(id);
    // Solo borradores: el backend responde `400` en otro estatus.
    if (!factura || supplierInvoiceRemoval(factura.estatus) !== "delete" || accionEnCurso(id)) return;
    setDeleteTargetId(id);
  };

  // ── PDF del proveedor y documento fusionado ────────────────────────────────
  // Todo vive en la VISTA, no en la celda: el menú de fila y el detalle comparten
  // el mismo selector de archivo, la misma confirmación de reemplazo y las mismas
  // mutaciones, y una subida en curso sobrevive a que la celda se desmonte.
  const { mutate: uploadPdf } = useUploadSupplierInvoicePdf();
  const { mutate: downloadMergedPdf } = useDownloadSupplierInvoiceMergedPdf();
  const { uploadingIds, downloadingIds } = usePendingSupplierInvoicePdfIds();
  /**
   * Input de archivo oculto, uno para toda la vista (filas y detalle). Se ubica
   * por `id` y no por ref: `openPdfPicker` lo llaman handlers que se arman
   * durante el render, y el React Compiler rechaza que lean una ref.
   */
  const pdfInputId = useId();
  /** Factura a la que va el archivo que se está eligiendo. */
  const [pdfTargetId, setPdfTargetId] = useState<number | null>(null);

  /** Abre el selector nativo; debe llamarse DENTRO del gesto del usuario. */
  const openPdfPicker = (id: number) => {
    setPdfTargetId(id);
    (document.getElementById(pdfInputId) as HTMLInputElement | null)?.click();
  };

  const handleAttachPdf = (id: number) => {
    if (!guardWrite()) return;
    const factura = findFactura(id);
    if (!factura) return;
    if (uploadingIds.includes(id)) {
      toast.error("Ya se está subiendo un PDF para esta factura. Espera a que termine.", {
        id: `pdf-en-curso-${id}`,
      });
      return;
    }
    // Reemplazar no se puede deshacer: se confirma nombrando el archivo actual.
    if (factura.tiene_pdf_adjunto) {
      setReplacePdfTargetId(id);
      return;
    }
    openPdfPicker(id);
  };

  const handlePdfFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Se vacía para que elegir el MISMO archivo otra vez vuelva a disparar `change`.
    event.target.value = "";
    const id = pdfTargetId;
    setPdfTargetId(null);
    if (!file || id === null) return;
    // Factura VIVA al momento de subir: su `tiene_pdf_adjunto`, `estatus` y `oc`
    // deciden el aviso y la invalidación.
    const factura = findFactura(id);
    if (!factura) {
      toast.error("La factura ya no está disponible.");
      return;
    }
    const motivo = validateSupplierInvoicePdf(file);
    if (motivo) {
      toast.error(motivo, { id: "pdf-factura-invalido", duration: 7000 });
      return;
    }
    uploadPdf({ factura, file });
  };

  const handleDownloadMergedPdf = (id: number) => {
    const factura = findFactura(id);
    if (!factura || downloadingIds.includes(id) || !canDownloadMergedPdf(factura)) return;
    downloadMergedPdf(factura);
  };

  /**
   * Una acción del menú de FILA, que no procede mientras se ven las filas del
   * filtro anterior. `rowsInert` no basta: un menú ya abierto vive en un portal.
   */
  const fromRow = (action: (id: number) => void) => (id: number) => {
    if (isPlaceholderData) toast.error(ROWS_LOADING, { id: "facturas-proveedor-rows-loading" });
    else action(id);
  };

  // ── Diálogos que se cierran solos ──────────────────────────────────────────
  // Solo si el servidor confirma que la factura ya no existe (un `404` de su
  // lectura en esta apertura): que las listas no la traigan no lo dice. Mientras
  // una acción PROPIA está en vuelo no se decide: la cierra su resultado. Se
  // ajusta en RENDER (estado derivado). Un objeto nuevo en cada cierre: la misma
  // factura puede desaparecer dos veces.
  const isDialogBusy =
    dialogId !== null &&
    (rowLock.isPending(dialogId) || pendingDeleteIds.includes(dialogId) || pendingCancelIds.includes(dialogId));
  const [goneFactura, setGoneFactura] = useState<{ id: number } | null>(null);
  if (isGone && dialogId !== null && !isDialogBusy) {
    setGoneFactura({ id: dialogId });
    setOpenDetailId(null);
    setEditTarget(null);
    setRegistrarTargetId(null);
    setCancelTargetId(null);
    setDeleteTargetId(null);
    setReplacePdfTargetId(null);
  }
  // Se dice por qué se cerró, la fila sale de las listas y `?factura=` de la URL.
  useEffect(() => {
    if (goneFactura === null) return;
    toast.error(SUPPLIER_INVOICE_STALE_MESSAGES.gone, { id: `factura-proveedor-stale-${goneFactura.id}-gone` });
    void queryClient.invalidateQueries({ queryKey: SUPPLIER_INVOICES_KEY });
    if (new URLSearchParams(window.location.search).has(SUPPLIER_INVOICE_OPEN_PARAM)) {
      window.history.replaceState(null, "", `${pathname}${withoutSupplierInvoiceOpenParam(window.location.search)}`);
    }
  }, [goneFactura, queryClient, pathname]);

  // Registrar y eliminar solo aplican a un `Borrador`, cancelar a una
  // `Registrada`. Si el detalle muestra que la factura de una confirmación
  // abierta cambió de estatus, se cierra con aviso. Mientras la acción PROPIA
  // está en vuelo no se decide: la cierra `runRowAction` al terminar.
  const staleRegistrar = getStaleRowDialogNotice({
    resource: "supplier-invoice",
    targetId: registrarTargetId,
    target: findFactura(registrarTargetId),
    statusField: "estatus",
    expectedEstado: "Borrador",
    isBusy: registrarTargetId !== null && rowLock.isPending(registrarTargetId),
    messages: SUPPLIER_INVOICE_STALE_MESSAGES,
  });
  if (staleRegistrar) {
    setRegistrarTargetId(null);
    setStaleNotice(staleRegistrar);
  }
  const staleCancel = getStaleRowDialogNotice({
    resource: "supplier-invoice",
    targetId: cancelTargetId,
    target: findFactura(cancelTargetId),
    statusField: "estatus",
    expectedEstado: "Registrada",
    isBusy: cancelTargetId !== null && pendingCancelIds.includes(cancelTargetId),
    messages: SUPPLIER_INVOICE_STALE_MESSAGES,
  });
  if (staleCancel) {
    setCancelTargetId(null);
    setStaleNotice(staleCancel);
  }
  const staleDelete = getStaleRowDialogNotice({
    resource: "supplier-invoice",
    targetId: deleteTargetId,
    target: findFactura(deleteTargetId),
    statusField: "estatus",
    expectedEstado: "Borrador",
    isBusy: deleteTargetId !== null && (rowLock.isPending(deleteTargetId) || pendingDeleteIds.includes(deleteTargetId)),
    messages: SUPPLIER_INVOICE_STALE_MESSAGES,
  });
  if (staleDelete) {
    setDeleteTargetId(null);
    setStaleNotice(staleDelete);
  }
  if (replacePdfTargetId !== null && findFactura(replacePdfTargetId) === null) {
    setReplacePdfTargetId(null);
  }
  const replacePdfTarget = findFactura(replacePdfTargetId);

  // La EDICIÓN se cierra si su factura dejó de ser `Borrador` (otra persona la
  // registró o canceló). Su foto seguiría ofreciendo "Guardar cambios", que el
  // backend aceptaría como edición de cabecera de una factura registrada.
  // Mientras haya una EDICIÓN (PATCH) de ESTA factura en vuelo no se decide: el
  // propio "Registrar" de la edición refresca antes de resolver y cierra el
  // diálogo al terminar.
  const editVivo = editTarget !== null ? findFactura(editTarget.id) : null;
  const editEnVuelo =
    useIsMutating({
      // Por llave, no solo por `id`: las variables de la descarga del documento
      // fusionado son la factura y también traen `id`.
      mutationKey: [...updateSupplierInvoiceMutationKey],
      predicate: (mutation) =>
        editTarget !== null &&
        (mutation.state.variables as { id?: number } | undefined)?.id === editTarget.id,
    }) > 0;
  const staleEdit = getStaleRowDialogNotice({
    resource: "supplier-invoice-edit",
    targetId: editTarget?.id ?? null,
    target: editVivo,
    statusField: "estatus",
    expectedEstado: "Borrador",
    isBusy: editEnVuelo,
    messages: editStaleMessages(editTarget ? supplierInvoiceFolioLabel(editTarget) : ""),
  });
  if (staleEdit) {
    setEditTarget(null);
    setStaleNotice(staleEdit);
  }

  const etiqueta = (id: number | null) => {
    if (id === null) return "";
    const factura = findFactura(id);
    return factura ? supplierInvoiceFolioLabel(factura) : `#${id}`;
  };

  /** Ejecuta una acción de fila bajo el candado de la fila y cierra SU diálogo al terminar. */
  const runRowAction = (
    id: number,
    estatus: "Registrada",
    close: (updater: (current: number | null) => number | null) => void,
  ) => {
    if (!rowLock.acquire(id)) return;
    updateAsync({ id, payload: { estatus } })
      // El hook ya avisó del error con su toast.
      .catch(() => {})
      .finally(() => {
        rowLock.release(id);
        close((current) => (current === id ? null : current));
      });
  };

  // Columnas estáticas: callbacks y "en vuelo" van por
  // `SupplierInvoiceRowActionsProvider`. Las opciones de los filtros de
  // encabezado se arman con el listado completo.
  const columns = withHeaderFilters(getColumns(), allFacturas, getSupplierInvoiceHeaderFilters());

  // Excel/PDF: EXACTAMENTE las filas que deja ver la tabla (filtros, búsqueda y
  // orden), y solo si son las del filtro vigente.
  const tableRef = useRef<DataTableHandle<FacturaProveedorLigera>>(null);
  const { exportCsv, exportPdf } = useListExport({
    getRows: () => {
      if (!hasLoaded || !urlFiltersMatch(SUPPLIER_INVOICES_TABLE, filters, window.location.search)) {
        throw new Error("Las facturas de proveedor aún se están actualizando. Intenta de nuevo.");
      }
      return tableRef.current?.getFilteredRows() ?? [];
    },
    columns: SUPPLIER_INVOICE_EXPORT_COLUMNS,
    title: "Facturas de proveedor",
    brand: "ERP LAZZAR · Finanzas",
    fileName: "facturas-de-proveedor",
    summary: (exported) => `${exported.length} factura${exported.length === 1 ? "" : "s"} de proveedor`,
  });

  // Chip de la SM (EC-919): su folio sale de las filas; sin ninguna, `SM #id`.
  const salidaMaquilaId = filters.salida_maquila;
  const salidaMaquilaFolio =
    salidaMaquilaId === undefined
      ? null
      : [...facturas, ...allFacturas]
          .find((f) => f.salida_maquila === salidaMaquilaId)
          ?.salida_maquila_folio?.trim() || `SM #${salidaMaquilaId}`;

  const detailFactura = openDetailId !== null && dialogFactura?.id === openDetailId ? dialogFactura : null;

  /** Abre el detalle de una factura por `?factura=` (el mismo camino que la CxP y la SM). */
  const openFacturaById = (id: number) => {
    const query = new URLSearchParams(window.location.search);
    query.set(SUPPLIER_INVOICE_OPEN_PARAM, String(id));
    window.history.replaceState(null, "", `${pathname}?${query.toString()}`);
    setOpenDetailId(id);
  };

  /**
   * Tras el alta, los filtros del usuario NO se tocan. Si la factura nueva no
   * está en la vista filtrada ya releída, se avisa que se creó pero no se ve con
   * estos filtros, con "Ver", que abre su detalle por `?factura=` (no necesita
   * otro filtro). La visibilidad sale de la lista releída, no de reimplementar
   * las reglas del backend. Si la relectura falla, no se afirma nada.
   */
  const handleCreated = async (factura: Pick<FacturaProveedorBase, "id" | "folio">) => {
    setIsFormOpen(false);
    const key = supplierInvoicesListKey(filters);
    const startedAt = Date.now();
    // `cancelRefetch: false`: espera la relectura que ya pidió la mutación.
    await queryClient.refetchQueries({ queryKey: key, exact: true }, { cancelRefetch: false }).catch(() => undefined);
    const state = queryClient.getQueryState<FacturaProveedorLigera[]>(key);
    if (!state || state.status !== "success" || state.dataUpdatedAt < startedAt) return;
    if ((state.data ?? []).some((f) => f.id === factura.id)) return;
    toast(
      (t) => (
        <span className="flex items-center gap-3 text-sm">
          <span>
            La factura {supplierInvoiceFolioLabel(factura)} se creó, pero no aparece con los filtros actuales.
          </span>
          <button
            type="button"
            className="shrink-0 font-semibold text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
            onClick={() => {
              toast.dismiss(t.id);
              openFacturaById(factura.id);
            }}
          >
            Ver
          </button>
        </span>
      ),
      { id: `factura-proveedor-oculta-${factura.id}`, duration: 12000 },
    );
  };

  // La barra solo cuenta y limpia SUS filtros: la SM (`salida_maquila`) sigue en
  // la URL como filtro de servidor, pero se quita solo con su chip.
  const hasBarFilters =
    filters.fecha_inicio !== undefined ||
    filters.fecha_fin !== undefined ||
    filters.proveedor !== undefined ||
    filters.responsable !== undefined;
  const clearBarFilters = () => {
    for (const key of ["fecha_inicio", "fecha_fin", "proveedor", "responsable"] as const) {
      setFilter(key, undefined);
    }
  };
  const editPartidas =
    editTarget === null ? 0 : (supplierInvoicePartidasCount(editVivo ?? editTarget) ?? 0);

  // `DataTable` se monta SIEMPRE: recibe `isLoading`/`isError` y alterna solo su
  // cuerpo, así que el toolbar sigue disponible durante la carga, ante un error y
  // mientras carga un filtro nuevo (entonces solo se bloquean las FILAS).
  return (
    <SupplierInvoiceRowActionsProvider
      value={{
        onViewDetail: fromRow(setOpenDetailId),
        onEdit: fromRow(handleEdit),
        onRegistrar: fromRow(handleRegistrar),
        onCancel: fromRow(handleCancel),
        onDelete: fromRow(handleDelete),
        onAttachPdf: fromRow(handleAttachPdf),
        onDownloadMergedPdf: fromRow(handleDownloadMergedPdf),
        uploadingIds,
        downloadingIds,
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
            options: buildDistinctFilterOptions(
              allFacturas,
              (r) => r.proveedor,
              (r) => r.proveedor_nombre?.trim() || `Proveedor #${r.proveedor}`,
            ),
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
              allFacturas,
              (r) => r.responsable,
              (r) => r.responsable_nombre,
            ),
            isLoading: isLoadingAll,
            optionsError,
            fallbackLabel: (id) => `Responsable #${id}`,
            onChange: (id) => setFilter("responsable", id),
          }}
          hasActiveFilters={hasBarFilters}
          onClear={clearBarFilters}
        />
        {/* Alto FIJO: la página hace scroll. */}
        <div className="h-[44rem] flex flex-col">
          <DataTable
            ref={tableRef}
            columns={columns}
            data={facturas}
            // Las del filtro anterior ya no se actualizan: no se actúa sobre ellas.
            rowsInert={isPlaceholderData}
            // También con el número de filas: un alta vuelve a la página 1.
            paginationResetKey={JSON.stringify([filters, facturas.length])}
            emptyMessage={
              salidaMaquilaId !== undefined
                ? "No hay facturas de maquila de esta salida con estos filtros."
                : hasBarFilters
                  ? "No hay facturas de proveedor con estos filtros."
                  : "No hay facturas de proveedor registradas."
            }
            searchPlaceholder="Buscar factura, OC, SM, recepción o proveedor..."
            fillHeight
            onRefetch={refresh}
            // La primera carga de un filtro ya la indican las filas atenuadas.
            isRefetching={(isFetching && !isPlaceholderData) || isFetchingAll}
            isLoading={isLoading}
            isError={isInitialError}
            errorTitle="Error al cargar las facturas de proveedor"
            errorMessage={listErrorMessage(error, "No se pudo cargar la información.")}
            onErrorRetry={retry}
            loadingAriaLabel="Cargando facturas de proveedor"
            getRowId={(row) => String(row.id)}
            actionButton={
              <div className="flex items-center gap-2 shrink-0">
                {/* Filtro por SM (EC-919): lo pone el detalle de la SM. */}
                {salidaMaquilaFolio && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 dark:border-sky-500/30 bg-sky-50 dark:bg-sky-500/10 pl-3 pr-1 py-1 text-xs font-semibold text-sky-700 dark:text-sky-300">
                    <span className="font-mono">Maquila · {salidaMaquilaFolio}</span>
                    <button
                      type="button"
                      onClick={() => setFilter("salida_maquila", undefined)}
                      aria-label={`Quitar el filtro de la salida a maquila ${salidaMaquilaFolio}`}
                      className="rounded-full px-1.5 leading-none hover:bg-sky-100 dark:hover:bg-sky-500/20 cursor-pointer"
                    >
                      ×
                    </button>
                  </span>
                )}
                <ListExportButtons
                  subject="facturas de proveedor"
                  disabled={!hasLoaded}
                  onExcel={() => void exportCsv()}
                  onPdf={() => void exportPdf()}
                />
                {/* Sin permiso de escritura no hay alta: el botón se oculta. */}
                {canWrite && (
                  <MainDialog
                    title={
                      <DialogHeader
                        title="Nueva Factura de Proveedor"
                        subtitle="Factura de mercancía recibida contra una orden de compra"
                        statusColor="indigo"
                        icon={FacturaProveedorIcon}
                      />
                    }
                    open={isFormOpen}
                    onOpenChange={setIsFormOpen}
                    maxWidth={DIALOG_WIDTH_SECTIONED_FORM}
                    trigger={
                      <Button variant="primary" rounded="full" className="hover:scale-105 active:scale-95">
                        + Nueva factura
                      </Button>
                    }
                  >
                    {isFormOpen && (
                      <SupplierInvoiceForm onSuccess={(factura) => void handleCreated(factura)} />
                    )}
                  </MainDialog>
                )}
              </div>
            }
          />
        </div>

        {/* El detalle pedido (fila o `?factura=`) aún sin registro: ninguna lista
            lo trae y su lectura no ha llegado o falló por otra causa que un 404
            (el 404 lo cierra, más arriba). Se abre ya, con su estado. */}
        {openDetailId !== null && !detailFactura && (
          <MainDialog
            open={true}
            onOpenChange={(open) => {
              if (!open) closeDetail();
            }}
            maxWidth="960px"
            title={
              <DialogHeader
                title="Detalle de la Factura de Proveedor"
                subtitle={`#${openDetailId}`}
                statusColor="indigo"
                icon={FacturaProveedorIcon}
              />
            }
          >
            {isDetailError ? (
              <div role="alert" className="flex flex-col items-center gap-3 py-10 text-center">
                <p className="text-sm text-slate-600 dark:text-slate-300">No se pudo cargar la factura.</p>
                <Button type="button" variant="secondary" rounded="full" onClick={retryDetail}>
                  Reintentar
                </Button>
              </div>
            ) : (
              <Loader className="py-10" title="Cargando factura..." />
            )}
          </MainDialog>
        )}

        {detailFactura && (
          <SupplierInvoiceDetailDialog
            factura={detailFactura}
            detail={{ isError: isDetailError, onRetry: retryDetail }}
            pdfActions={{
              onAttach: () => handleAttachPdf(detailFactura.id),
              onDownloadMerged: () => handleDownloadMergedPdf(detailFactura.id),
              isUploading: uploadingIds.includes(detailFactura.id),
              isDownloading: downloadingIds.includes(detailFactura.id),
              attachBlock: financeWriteBlock(write, FINANCE_WRITE_PERMISSION_REASON),
            }}
            canAdjust={canWrite && detailFactura.estatus === "Borrador" && isFacturaMaquila(detailFactura)}
            open={true}
            onOpenChange={(open) => {
              if (!open) closeDetail();
            }}
          />
        )}

        {editTarget && (
          <MainDialog
            title={
              <DialogHeader
                title="Editar Factura de Proveedor"
                subtitle={`Borrador ${supplierInvoiceFolioLabel(editTarget)}: las partidas y los importes ya no se pueden cambiar`}
                statusColor="indigo"
                icon={FacturaProveedorIcon}
              />
            }
            open={true}
            onOpenChange={(open) => {
              if (!open) setEditTarget(null);
            }}
            maxWidth={DIALOG_WIDTH_FORM}
          >
            <SupplierInvoiceEditForm
              factura={editTarget}
              numPartidas={editPartidas}
              onSuccess={() => setEditTarget(null)}
            />
          </MainDialog>
        )}

        {registrarTargetId !== null && (
          <ConfirmDialog
            open={true}
            // En vuelo queda abierta y bloqueada (ver `guardClose`).
            {...rowLock.guardClose(
              registrarTargetId,
              () => setRegistrarTargetId(null),
              pendingUpdateIds.includes(registrarTargetId),
            )}
            title="Registrar Factura de Proveedor"
            description={`¿Deseas registrar la factura ${etiqueta(registrarTargetId)}? Se generará su cuenta por pagar (CxP) con el total de la factura y sus importes quedarán congelados: después ya no podrá cambiar el total, el proveedor ni la moneda, ni volver a borrador; solo podrá cancelarse con un motivo.`}
            confirmText={
              rowLock.isPending(registrarTargetId) ? "Registrando..." : "Registrar y generar CxP"
            }
            cancelText="Volver"
            // `closeOnConfirm={false}`: lo cierra `runRowAction` al terminar.
            closeOnConfirm={false}
            onConfirm={() => runRowAction(registrarTargetId, "Registrada", setRegistrarTargetId)}
            confirmColor="amber"
          />
        )}

        {/* Cancelar una `Registrada` con el motivo obligatorio (EC-950). */}
        <CancelReasonDialogFor
          target={findFactura(cancelTargetId)}
          content={supplierInvoiceCancelDialogContent}
          open={cancelTargetId !== null}
          onOpenChange={(open) => {
            if (!open) setCancelTargetId(null);
          }}
        />

        {deleteTargetId !== null && (
          <ConfirmDialog
            open={true}
            // En vuelo queda abierta y bloqueada (ver `guardClose`).
            {...rowLock.guardClose(
              deleteTargetId,
              () => setDeleteTargetId(null),
              pendingDeleteIds.includes(deleteTargetId),
            )}
            title="Eliminar borrador"
            description={`¿Deseas eliminar el borrador ${etiqueta(deleteTargetId)}? Todavía no genera cuenta por pagar ni póliza: se borra del listado y no se puede deshacer.`}
            confirmText={rowLock.isPending(deleteTargetId) ? "Eliminando..." : "Eliminar borrador"}
            cancelText="Volver"
            closeOnConfirm={false}
            onConfirm={() => {
              const id = deleteTargetId;
              const factura = findFactura(id);
              if (!factura || !rowLock.acquire(id)) return;
              deleteAsync(factura)
                // El hook ya avisó del error con su toast.
                .catch(() => {})
                .finally(() => {
                  rowLock.release(id);
                  setDeleteTargetId((current) => (current === id ? null : current));
                });
            }}
            confirmColor="red"
          />
        )}

        {replacePdfTarget && (
          <ConfirmDialog
            open={true}
            onOpenChange={(open) => {
              if (!open) setReplacePdfTargetId(null);
            }}
            title="Reemplazar PDF de la factura"
            description={`La factura ${etiqueta(replacePdfTarget.id)} ya tiene adjunto "${replacePdfTarget.pdf_adjunto_nombre || "un PDF"}". El archivo que elijas lo reemplazará y el actual no se podrá recuperar.`}
            confirmText="Elegir nuevo PDF"
            cancelText="Volver"
            // El selector se abre DENTRO del clic de confirmar (gesto del usuario).
            onConfirm={() => openPdfPicker(replacePdfTarget.id)}
            confirmColor="amber"
          />
        )}

        {/* Selector de archivo oculto — uno para toda la vista (ver `openPdfPicker`). */}
        <input
          id={pdfInputId}
          type="file"
          accept={SUPPLIER_INVOICE_PDF_ACCEPT}
          className="hidden"
          onChange={handlePdfFileChange}
          aria-hidden="true"
          tabIndex={-1}
        />
      </div>
    </SupplierInvoiceRowActionsProvider>
  );
}
