"use client";

import { ColumnDef, createColumnHelper } from "@tanstack/react-table";
import type { InvoiceListRow } from "../interfaces/invoice.interface";
import { BanIcon, EmailIcon, ViewIcon } from "../../../components/Icons";
import type { ActionMenuItem } from "@/src/components/ActionMenu";
import { FolioActionMenu } from "@/src/components/FolioActionMenu";
import { PedidoFolioLink } from "@/src/features/orders/components/PedidoFolioLink";
import { amountColumn } from "@/src/components/amountColumn";
import { StatusBadge } from "@/src/components/StatusBadge";
import { CancellationRequestedIndicator } from "@/src/components/CancellationRequestedIndicator";
import type { HeaderFilterSpec } from "@/src/components/withHeaderFilters";
import { optionsFromConfig } from "@/src/utils/columnFilterOptions";
import { formatShortCalendarDate } from "@/src/utils/formatDate";
import { INVOICE_STATUS_CONFIG, isInvoiceSendable } from "../constants/invoiceStatus";
import { invoiceDetailHref } from "../constants/invoiceDetailOrigins";
import { useInvoiceRowActionsContext } from "../hooks/useInvoiceListDocumentActions";
import {
  INVOICE_NON_FISCAL_PDF_MESSAGE,
  invoiceEmailLabel,
  isInvoicePdfNonFiscal,
} from "../utils/invoiceStamping";
import {
  CANCEL_CANCELLED_INVOICE_CFDI_LABEL,
  INVOICE_CFDI_CANCELLATION_REQUESTED_HINT,
  INVOICE_CFDI_CANCELLATION_REQUESTED_LABEL,
  getInvoiceCancelBlockReason,
  isInvoiceCfdiCancellationRequested,
} from "../utils/invoiceCancellation";
import {
  INVOICE_CFDI_STATE_CONFIG,
  getInvoiceCfdiState,
  getInvoiceCfdiStateLabel,
} from "../utils/invoiceCfdiState";

// ── Celda de folio ────────────────────────────────────────────────────────────

/**
 * Primera columna: el folio ES el menú de la fila (`FolioActionMenu`) y debajo
 * va su estatus —no hay columnas aparte "Estatus" ni "Acciones"—. "Ver
 * detalle" va primero y es un ENLACE real (`href`), así que Ctrl+clic o clic
 * medio abren la página en otra pestaña. Sin folio se muestra `#id`, también
 * en el nombre accesible. Callbacks, permisos y "en curso" llegan por
 * `InvoiceRowActionsProvider` (ver `useInvoiceListDocumentActions`), no por
 * las columnas. Abrir el menú no hace ninguna petición.
 *
 * "Enviar correo" pide el retrieve al activarse. Se oculta sin `E-FIN-FACTURAS`
 * (`canSendInvoiceEmail`, como "Enviar CFDI"), si el estatus no es
 * enviable o si la fila trae `activo === false`; además, al activarse se
 * bloquea contra el retrieve fresco. En una factura timbrada se rotula como no
 * fiscal: el PDF del ERP que adjunta no es el CFDI (no lleva sello).
 * "Descargar PDF" no va en el menú: vive en el encabezado del detalle (EC-855,
 * EC-859).
 *
 * "Cancelar factura" sigue la regla única `canCancelInvoice` (permiso +
 * `activo === true` + Borrador o Emitida). Solo ABRE el diálogo, que vive en
 * `InvoiceList`: si un filtro de estatus oculta la fila al quedar Cancelada, el
 * diálogo no se desmonta. Una timbrada también se cancela (el diálogo avisa
 * que primero va al SAT). Lo único que la bloquea es el timbrado pendiente de
 * confirmación (`getInvoiceCancelBlockReason`): el item se deshabilita con el
 * motivo debajo, y el precheck de `useCancelInvoice` lo vuelve a revisar con
 * el retrieve fresco al confirmar.
 *
 * "Cancelar CFDI ante el SAT" (EC-764) es para una factura YA `Cancelada` con
 * el CFDI vigente (`canCancelCancelledInvoiceCfdi`); nunca aparece junto a
 * "Cancelar factura". También solo abre su diálogo, que vive en `InvoiceList`.
 *
 * Con la cancelación del CFDI solicitada y pendiente de que el receptor la
 * acepte, junto al estatus va el reloj compartido
 * (`CancellationRequestedIndicator`). Es un estado válido, no uno obsoleto.
 */
const FolioCell = ({ invoice }: { invoice: InvoiceListRow }) => {
  const invoiceLabel = invoice.folio || `#${invoice.id}`;
  const {
    canSendEmail,
    onSendEmail,
    pendingIds,
    companyPending,
    canCancel,
    onCancel,
    canCancelCfdi,
    onCancelCfdi,
  } = useInvoiceRowActionsContext();
  const pending = pendingIds.includes(invoice.id);
  const nonFiscalPdf = isInvoicePdfNonFiscal(invoice);
  const cancelBlockReason = getInvoiceCancelBlockReason(invoice);

  const items: ActionMenuItem[] = [
    {
      label: "Ver detalle",
      icon: ViewIcon,
      href: invoiceDetailHref(invoice.id, "invoicing"),
    },
    {
      label: invoiceEmailLabel({ nonFiscal: nonFiscalPdf }),
      description: nonFiscalPdf ? INVOICE_NON_FISCAL_PDF_MESSAGE : undefined,
      icon: EmailIcon,
      onSelect: () => onSendEmail(invoice.id),
      // El adjunto es el PDF del ERP, con la empresa en el encabezado.
      disabled: pending || companyPending,
      visible: canSendEmail && invoice.activo !== false && isInvoiceSendable(invoice.estatus),
    },
    {
      label: "Cancelar factura",
      icon: BanIcon,
      onSelect: () => onCancel(invoice),
      visible: canCancel(invoice),
      disabled: cancelBlockReason !== null,
      description: cancelBlockReason ?? undefined,
    },
    {
      label: CANCEL_CANCELLED_INVOICE_CFDI_LABEL,
      icon: BanIcon,
      onSelect: () => onCancelCfdi(invoice),
      visible: canCancelCfdi(invoice),
    },
  ];

  return (
    <FolioActionMenu
      folio={invoiceLabel}
      items={items}
      status={
        <span className="inline-flex items-center gap-1.5">
          <StatusBadge status={getInvoiceCfdiState(invoice)} config={INVOICE_CFDI_STATE_CONFIG} />
          {isInvoiceCfdiCancellationRequested(invoice) && (
            <CancellationRequestedIndicator
              label={INVOICE_CFDI_CANCELLATION_REQUESTED_LABEL}
              hint={INVOICE_CFDI_CANCELLATION_REQUESTED_HINT}
            />
          )}
        </span>
      }
    />
  );
};

// ── Columnas ──────────────────────────────────────────────────────────────────

const columnHelper = createColumnHelper<InvoiceListRow>();

/** Texto del cliente: su nombre resuelto, o `Cliente #N` si llega vacío. */
export const getClienteLabel = (invoice: InvoiceListRow): string =>
  invoice.cliente_nombre || `Cliente #${invoice.cliente}`;

/** Importe de la factura en su moneda (`moneda_nombre` trae el código ISO). */
const invoiceAmountColumn = (
  field: "subtotal" | "impuestos" | "total",
  header: string,
  strong = false,
) =>
  amountColumn<InvoiceListRow>({
    id: field,
    header,
    getAmount: (row) => row[field],
    getCurrency: (row) => row.moneda_nombre,
    strong,
  });

/**
 * Columnas del listado de facturas. No reciben nada: callbacks y "en curso"
 * llegan por `InvoiceRowActionsProvider`, así una acción no remonta las celdas.
 *
 * Las siete visibles suman 1217px, el ancho de la tabla a 1440px con el menú
 * lateral contraído (EC-1070): sin scroll horizontal ni columnas estiradas, y
 * con el folio y el estado del CFDI en su ancho.
 */
export const getInvoiceColumns = () =>
  [
    // Fecha de emisión + pedido + estatus en una sola celda.
    columnHelper.accessor("fecha_emision", {
      header: "Fecha / Pedido",
      size: 210,
      cell: (info) => {
        const invoice = info.row.original;
        return (
          <div className="flex flex-col gap-0.5 text-[13px] leading-tight">
            <span className="text-slate-700 dark:text-slate-200 tabular-nums">
              {formatShortCalendarDate(invoice.fecha_emision)}
            </span>
            <span className="flex items-center gap-1.5">
            {invoice.pedido !== null ? (
              <PedidoFolioLink
                pedidoId={invoice.pedido}
                folio={invoice.pedido_folio}
                from="invoice"
                className="whitespace-nowrap font-mono text-xs font-semibold"
                plainClassName="text-slate-600 dark:text-slate-300"
              />
            ) : (
              <span className="text-xs text-slate-400">Sin pedido</span>
            )}
              <StatusBadge status={invoice.estatus} config={INVOICE_STATUS_CONFIG} />
            </span>
          </div>
        );
      },
    }),
    // Folio (menú de la fila) con el estado del CFDI debajo.
    columnHelper.accessor((row) => row.folio || `#${row.id}`, {
      id: "folio",
      header: "Factura / CFDI",
      size: 195,
      cell: (info) => <FolioCell invoice={info.row.original} />,
    }),
    // Ocultas: mantienen estatus, CFDI y pedido en la búsqueda global.
    columnHelper.accessor("estatus", {
      header: "Estatus",
      meta: { hiddenByDefault: true },
      cell: (info) => <StatusBadge status={info.getValue()} config={INVOICE_STATUS_CONFIG} />,
    }),
    columnHelper.accessor((row) => getInvoiceCfdiStateLabel(row), {
      id: "cfdi",
      header: "CFDI",
      meta: { hiddenByDefault: true },
      cell: (info) => (
        <StatusBadge status={getInvoiceCfdiState(info.row.original)} config={INVOICE_CFDI_STATE_CONFIG} />
      ),
    }),
    columnHelper.accessor((row) => row.pedido_folio ?? "", {
      id: "pedido_folio",
      header: "Pedido",
      meta: { hiddenByDefault: true },
    }),
    columnHelper.accessor((row) => getClienteLabel(row), {
      id: "cliente_nombre",
      header: "Cliente",
      size: 231,
      cell: (info) => (
        <span
          className="block max-w-[16rem] truncate text-[13px] font-medium text-slate-700 dark:text-slate-200"
          title={info.getValue()}
        >
          {info.getValue()}
        </span>
      ),
    }),
    invoiceAmountColumn("subtotal", "Subtotal"),
    invoiceAmountColumn("impuestos", "IVA"),
    invoiceAmountColumn("total", "Total", true),
    columnHelper.accessor((row) => row.vendedor_nombre ?? "", {
      id: "vendedor_nombre",
      header: "Vendedor",
      size: 231,
      cell: (info) => (
        <span
          className="block max-w-[15rem] truncate text-[13px] text-slate-600 dark:text-slate-300"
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
        <span className="text-[13px] text-slate-600 dark:text-slate-300 tabular-nums">
          {formatShortCalendarDate(info.row.original.fecha_vencimiento)}
        </span>
      ),
    }),
    columnHelper.accessor("moneda_nombre", {
      header: "Moneda",
      meta: { hiddenByDefault: true },
    }),
  ] as ColumnDef<InvoiceListRow>[];

/**
 * Filtros de encabezado (estilo Excel) de esta tabla, para `withHeaderFilters`:
 * - «Fecha / Pedido» filtra por `estatus` (su badge), con ficha "Estatus: …":
 *   el catálogo completo de `INVOICE_STATUS_CONFIG` y al final cada valor
 *   desconocido de las filas, crudo.
 * - El folio filtra por `getInvoiceCfdiState` (su badge), con ficha "CFDI: …":
 *   los cinco estados, en su orden.
 *
 * Filtran en memoria lo que devolvió el servidor. Cliente y vendedor NO van
 * aquí: son del servidor y viven solo en la barra (`DocumentListFilters`).
 * Filtrar NO toca los KPIs (`InvoiceStats` lee el listado completo).
 */
export const getInvoiceHeaderFilters = (): Partial<
  Record<string, HeaderFilterSpec<InvoiceListRow>>
> => ({
  fecha_emision: {
    type: "options",
    filterLabel: "estatus",
    get: (r) => r.estatus,
    options: optionsFromConfig(INVOICE_STATUS_CONFIG),
  },
  folio: {
    type: "options",
    filterLabel: "CFDI",
    get: (r) => getInvoiceCfdiState(r),
    options: optionsFromConfig(INVOICE_CFDI_STATE_CONFIG),
  },
});
