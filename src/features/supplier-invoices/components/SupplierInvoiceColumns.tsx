"use client";

import { ColumnDef, createColumnHelper } from "@tanstack/react-table";
import { type ActionMenuItem } from "@/src/components/ActionMenu";
import { FolioLink } from "@/src/components/FolioLink";
import { amountColumn } from "@/src/components/amountColumn";
import { FolioActionMenu } from "@/src/components/FolioActionMenu";
import { FINANCE_WRITE_PERMISSION_REASON } from "@/src/constants/financePermissions";
import { financeWriteBlock } from "@/src/utils/financeWrite";
import { StatusBadge } from "@/src/components/StatusBadge";
import type { HeaderFilterSpec } from "@/src/components/withHeaderFilters";
import {
  BanIcon,
  CheckCircleIcon,
  DeleteIcon,
  DownloadIcon,
  EditIcon,
  UploadIcon,
  ViewIcon,
} from "@/src/components/Icons";
import { optionsFromConfig } from "@/src/utils/columnFilterOptions";
import { formatShortCalendarDate } from "@/src/utils/formatDate";
import { purchaseOrderDetailHref } from "@/src/features/purchase-orders/constants/purchaseOrderDetailOrigins";
import {
  FACTURA_PROVEEDOR_ESTATUS_CONFIG,
  SUPPLIER_INVOICE_PDF_STATE_CONFIG,
  supplierInvoicePdfState,
} from "../constants/supplierInvoiceStatus";
import { motivoBloqueoRegistro } from "../schemas/supplier-invoice.schema";
import type { FacturaProveedorLigera } from "../interfaces/supplier-invoice.interface";
import {
  canDownloadMergedPdf,
  mergedPdfLabel,
  supplierInvoiceRelatedDocument,
} from "../utils/supplierInvoiceLabels";
import { supplierInvoiceFolioLabel } from "../utils/supplierInvoiceExport";
import { useSupplierInvoiceRowActionsContext } from "../hooks/useSupplierInvoiceRowActions";
import { supplierInvoiceRemoval } from "../utils/supplierInvoiceCancelAction";

const columnHelper = createColumnHelper<FacturaProveedorLigera>();

/**
 * Celda del folio: el folio ES el menú de la fila (`FolioActionMenu`, modo
 * folio) y debajo va su estado secundario, el PDF del proveedor (como
 * el CFDI en Facturación). "Ver detalle" es siempre la primera acción.
 * Callbacks y "en vuelo" llegan por contexto
 * (`SupplierInvoiceRowActionsProvider`), no por `getColumns`: así empezar o
 * terminar una subida o descarga solo re-renderiza esta celda, sin remontar
 * las demás ni cerrar el menú abierto de otra fila.
 */
function SupplierInvoiceFolioCell({ factura }: { factura: FacturaProveedorLigera }) {
  const callbacks = useSupplierInvoiceRowActionsContext();
  const uploading = callbacks.uploadingIds.includes(factura.id);
  const downloading = callbacks.downloadingIds.includes(factura.id);
  // Sin permiso de escritura las escrituras se muestran deshabilitadas con su
  // motivo (convención de los flujos de Finanzas). Descargar es una lectura.
  const writeBlock = financeWriteBlock(callbacks.write, FINANCE_WRITE_PERMISSION_REASON);

  const menuItems: ActionMenuItem[] = [
    { label: "Ver detalle", icon: ViewIcon, onSelect: () => callbacks.onViewDetail(factura.id) },
    // PDF del proveedor y documento fusionado: en CUALQUIER estatus, incluida
    // `Cancelada` (el backend lo permite). No hay "Quitar PDF": no existe borrado.
    {
      label: uploading
        ? "Subiendo PDF..."
        : factura.tiene_pdf_adjunto
          ? "Reemplazar PDF"
          : "Adjuntar PDF",
      icon: UploadIcon,
      onSelect: () => callbacks.onAttachPdf(factura.id),
      disabled: uploading || writeBlock.disabled,
      description: writeBlock.description,
    },
    {
      label: downloading ? "Generando documento..." : `Descargar ${mergedPdfLabel(factura)}`,
      icon: DownloadIcon,
      onSelect: () => callbacks.onDownloadMergedPdf(factura.id),
      disabled: downloading,
      // Sin PDF adjunto el backend responde 400: la acción ni se ofrece. Sin
      // OC (factura de maquila) lleva la SM en su lugar (nucleo-erp #1233).
      visible: canDownloadMergedPdf(factura),
    },
  ];

  // Solo un `Borrador` es editable, registrable y eliminable (`DELETE`, EC-950);
  // una `Registrada` se cancela con motivo (`cancelar/`); `Cancelada` no admite
  // ninguna acción que mute.
  if (factura.estatus === "Borrador") {
    menuItems.push({
      label: "Editar",
      icon: EditIcon,
      onSelect: () => callbacks.onEdit(factura.id),
      disabled: writeBlock.disabled,
      description: writeBlock.description,
    });

    // Cuando algo impide registrar (sin partidas, total en cero o sin
    // vencimiento; ver `motivoBloqueoRegistro`) la etiqueta lo anticipa, pero
    // la opción sigue HABILITADA a propósito: al pulsarla, el handler de la
    // lista corta ANTES de abrir la confirmación y explica el motivo y qué
    // hacer. Una opción deshabilitada no puede explicarlo; el aviso sí. Las
    // partidas se cuentan con `num_partidas` de la fila ligera (EC-1015).
    // Excepción: sin tipo de cambio va DESHABILITADA con su motivo a la vista.
    const bloqueo = motivoBloqueoRegistro(factura);
    const sinTipoCambio = bloqueo?.tipo === "sin_tipo_cambio";
    menuItems.push({
      label: bloqueo ? `Registrar (${bloqueo.etiqueta})` : "Registrar",
      icon: CheckCircleIcon,
      onSelect: () => callbacks.onRegistrar(factura.id),
      disabled: writeBlock.disabled || sinTipoCambio,
      description: writeBlock.description ?? (sinTipoCambio ? bloqueo?.mensaje : undefined),
    });

    menuItems.push({
      label: "Eliminar borrador",
      icon: DeleteIcon,
      onSelect: () => callbacks.onDelete(factura.id),
      disabled: writeBlock.disabled,
      description: writeBlock.description,
    });
  }

  if (supplierInvoiceRemoval(factura.estatus) === "cancel") {
    const cancelBlock = financeWriteBlock(callbacks.cancel, callbacks.cancel.reason);
    menuItems.push({
      label: "Cancelar factura",
      icon: BanIcon,
      onSelect: () => callbacks.onCancel(factura.id),
      disabled: cancelBlock.disabled,
      description: cancelBlock.description,
    });
  }

  return (
    <FolioActionMenu
      folio={supplierInvoiceFolioLabel(factura)}
      items={menuItems}
      status={
        <StatusBadge status={supplierInvoicePdfState(factura)} config={SUPPLIER_INVOICE_PDF_STATE_CONFIG} />
      }
    />
  );
}

const RELATED_TEXT_CLASS =
  "whitespace-nowrap font-mono text-xs font-semibold text-slate-600 dark:text-slate-300";

/**
 * Documento relacionado de la primera columna: la OC enlaza a su detalle si el
 * usuario puede abrirlo (`AccessibleLink`: Compras pide `R-COMPRAS-OC`, que no
 * implica el permiso de Finanzas); la SM es texto, no tiene página propia. El
 * proveedor viaja para que el "Volver" de la OC regrese con él elegido.
 */
function RelatedDocument({ factura }: { factura: FacturaProveedorLigera }) {
  const related = supplierInvoiceRelatedDocument(factura);
  if (related.kind !== "oc" || !related.linkable) {
    return <span className={RELATED_TEXT_CLASS}>{related.label}</span>;
  }
  return (
    <FolioLink
      href={purchaseOrderDetailHref(related.id, "supplier-invoices", { proveedor: factura.proveedor })}
      title={`Ver la orden de compra ${related.label}`}
      className="whitespace-nowrap font-mono text-xs font-semibold"
      plainClassName="text-slate-600 dark:text-slate-300"
    >
      {related.label}
    </FolioLink>
  );
}

/** Importe de la factura en su moneda (`moneda_codigo`). */
const supplierInvoiceAmountColumn = (field: "subtotal" | "impuestos" | "total", header: string, strong = false) =>
  amountColumn<FacturaProveedorLigera>({
    id: field,
    header,
    getAmount: (row) => row[field],
    getCurrency: (row) => row.moneda_codigo,
    strong,
  });

/**
 * Columnas del listado de facturas de proveedor, con el formato de Facturación
 * (EC-1010, molde de CxP). No reciben nada: callbacks y "en vuelo" llegan al
 * menú por contexto, así que el arreglo es estático.
 *
 * Las acciones solo INVOCAN callbacks: los diálogos (detalle, edición, registrar,
 * cancelar, eliminar, reemplazar PDF) y el selector de archivo viven en
 * `SupplierInvoiceList`. Una celda se desmonta al ordenar, filtrar o paginar, y
 * registrar/cancelar cambian el `estatus` —que es un filtro—.
 *
 * Proveedor y responsable se filtran en el SERVIDOR desde la barra: sus
 * columnas no llevan filtro de encabezado. Las ocultas (`hiddenByDefault`)
 * mantienen estatus, OC/SM, recepción, vencimiento y moneda en la búsqueda.
 *
 * Toda columna con `accessorFn` sobre un campo nullable lo colapsa a `""`: la
 * búsqueda global decide si una columna es filtrable mirando el valor de la
 * primera fila, y un `null` ahí la dejaría fuera.
 */
export const getColumns = () =>
  [
    // Fecha de emisión + documento relacionado (OC o SM) + estatus en una celda.
    columnHelper.accessor("fecha_emision", {
      header: "Fecha / Relacionado",
      size: 190,
      cell: (info) => {
        const factura = info.row.original;
        return (
          <div className="flex flex-col gap-0.5 text-[13px] leading-tight">
            <span className="text-slate-700 dark:text-slate-200 tabular-nums">
              {formatShortCalendarDate(factura.fecha_emision)}
            </span>
            <span className="flex items-center gap-1.5">
              <RelatedDocument factura={factura} />
              <StatusBadge status={factura.estatus} config={FACTURA_PROVEEDOR_ESTATUS_CONFIG} />
            </span>
          </div>
        );
      },
    }),
    // Folio (menú de la fila) + PDF. `folio` es nullable y no único: se cae al
    // `#id`, que siempre existe (la de maquila nace sin folio).
    columnHelper.accessor((row) => supplierInvoiceFolioLabel(row), {
      id: "folio",
      header: "Factura / PDF",
      size: 160,
      sortingFn: "alphanumeric",
      cell: (info) => <SupplierInvoiceFolioCell factura={info.row.original} />,
    }),
    // Ocultas: mantienen estos datos en la búsqueda global.
    columnHelper.accessor("estatus", {
      header: "Estatus",
      meta: { hiddenByDefault: true },
      cell: (info) => <StatusBadge status={info.getValue()} config={FACTURA_PROVEEDOR_ESTATUS_CONFIG} />,
    }),
    columnHelper.accessor((row) => supplierInvoiceRelatedDocument(row).label, {
      id: "relacionado",
      header: "OC / SM",
      sortingFn: "alphanumeric",
      meta: { hiddenByDefault: true },
    }),
    columnHelper.accessor("recepcion_folio", {
      header: "Recepción",
      sortingFn: "alphanumeric",
      meta: { hiddenByDefault: true },
    }),
    columnHelper.accessor((row) => row.proveedor_nombre ?? "", {
      id: "proveedor_nombre",
      header: "Proveedor",
      size: 180,
      cell: (info) => (
        <span
          className="block truncate text-[13px] font-medium text-slate-700 dark:text-slate-200"
          title={info.getValue() || undefined}
        >
          {info.getValue() || "—"}
        </span>
      ),
    }),
    supplierInvoiceAmountColumn("subtotal", "Subtotal"),
    // `impuestos` es el total de impuestos: el backend no separa el IVA (como en CxP).
    supplierInvoiceAmountColumn("impuestos", "IVA"),
    supplierInvoiceAmountColumn("total", "Total", true),
    // `null` en las de maquila, sin OC o con la OC de otra empresa (EC-1014).
    columnHelper.accessor((row) => row.responsable_nombre ?? "", {
      id: "responsable_nombre",
      header: "Responsable",
      size: 130,
      cell: (info) => (
        <span
          className="block truncate text-[13px] text-slate-600 dark:text-slate-300"
          title={info.getValue() || undefined}
        >
          {info.getValue() || "—"}
        </span>
      ),
    }),
    columnHelper.accessor((row) => row.fecha_vencimiento ?? "", {
      id: "fecha_vencimiento",
      header: "Vencimiento",
      meta: { hiddenByDefault: true },
      cell: (info) => (
        <span className="whitespace-nowrap text-[13px] tabular-nums text-slate-600 dark:text-slate-300">
          {formatShortCalendarDate(info.getValue() || null)}
        </span>
      ),
    }),
    columnHelper.accessor((row) => row.moneda_codigo ?? "", {
      id: "moneda_codigo",
      header: "Moneda",
      meta: { hiddenByDefault: true },
    }),
  ] as ColumnDef<FacturaProveedorLigera>[];

/**
 * Filtros de encabezado (estilo Excel) de esta tabla, para `withHeaderFilters`.
 * Filtran en MEMORIA las filas ya pedidas al servidor:
 * - La primera columna filtra por `estatus` (su badge), con ficha "Estatus: …".
 *   No va al servidor aunque `?estatus=` ya se valida allá (nucleo-erp#1601):
 *   el endpoint devuelve el arreglo completo y filtrar las filas cargadas no
 *   necesita otra petición (ver `SUPPLIER_INVOICES_TABLE`).
 * - El folio filtra por su estado secundario, el PDF: el backend no tiene ese
 *   filtro.
 */
export const getSupplierInvoiceHeaderFilters = (): Partial<
  Record<string, HeaderFilterSpec<FacturaProveedorLigera>>
> => ({
  fecha_emision: {
    type: "options",
    filterLabel: "estatus",
    get: (r) => r.estatus,
    options: optionsFromConfig(FACTURA_PROVEEDOR_ESTATUS_CONFIG),
  },
  folio: {
    type: "options",
    filterLabel: "PDF",
    get: (r) => supplierInvoicePdfState(r),
    options: optionsFromConfig(SUPPLIER_INVOICE_PDF_STATE_CONFIG),
  },
});
