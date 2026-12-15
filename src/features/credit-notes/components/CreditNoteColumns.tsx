"use client";

import { ColumnDef, createColumnHelper } from "@tanstack/react-table";
import { FolioLink } from "@/src/components/FolioLink";
import type { ActionMenuItem } from "@/src/components/ActionMenu";
import { amountColumn } from "@/src/components/amountColumn";
import { FolioActionMenu } from "@/src/components/FolioActionMenu";
import { StatusBadge } from "@/src/components/StatusBadge";
import { BanIcon, CheckCircleIcon, DeleteIcon, ViewIcon } from "@/src/components/Icons";
import type { HeaderFilterSpec } from "@/src/components/withHeaderFilters";
import { optionsFromConfig } from "@/src/utils/columnFilterOptions";
import { formatShortCalendarDate } from "@/src/utils/formatDate";
import { financeWriteBlock } from "@/src/utils/financeWrite";
import { invoiceDetailHref } from "@/src/features/invoicing/constants/invoiceDetailOrigins";
import { NOTA_CREDITO_ESTATUS_CONFIG } from "../constants/creditNoteStatus";
import type { NotaCreditoListRow } from "../interfaces/credit-note.interface";
import {
  CREDIT_NOTE_EMIT_PERMISSION_REASON,
  CREDIT_NOTE_WRITE_PERMISSION_REASON,
  getCreditNoteCancelBlockReason,
} from "../utils/creditNoteStamping";
import {
  CREDIT_NOTE_CFDI_STATE_CONFIG,
  getCreditNoteCfdiState,
  getCreditNoteCfdiStateLabel,
} from "../utils/creditNoteCfdiState";
import { getClienteLabel, getFacturaLabel, getNotaLabel } from "../utils/creditNoteLabels";
import { useCreditNoteRowActionsContext } from "../hooks/useCreditNoteRowActions";
import {
  CANCEL_CANCELLED_CREDIT_NOTE_CFDI_LABEL,
  isCancelledCreditNoteCfdiOffered,
} from "../utils/creditNoteCancellation";
import { getCreditNoteBreakdownBlockReason } from "../utils/creditNoteBreakdown";

// ── Folio: menú de la fila ────────────────────────────────────────────────────

/**
 * Celda del folio: el folio ES el menú de la fila (`FolioActionMenu`) y debajo
 * va el estado de su CFDI. `folio` puede venir vacío —el backend NO lo
 * autogenera—: se cae al `#id`, que siempre existe. "Ver detalle" es siempre la
 * primera acción.
 *
 * Las acciones solo INVOCAN callbacks, que llegan por
 * `CreditNoteRowActionsProvider`: los diálogos de detalle, emisión, cancelación
 * y borrado se montan en `CreditNoteList`. Una celda se desmonta al ordenar,
 * filtrar o paginar —y las tres mutaciones cambian el `estatus`, que es justo
 * uno de los filtros—, así que un diálogo montado en ella desaparecería a media
 * interacción.
 */
function CreditNoteFolioCell({ nota }: { nota: NotaCreditoListRow }) {
  const { onViewDetail, onEmitir, onCancel, onCancelCfdi, onDelete, write } =
    useCreditNoteRowActionsContext();
  const { id, estatus } = nota;
  const isDraft = estatus === "Borrador";
  const writeBlock = financeWriteBlock(write, CREDIT_NOTE_WRITE_PERMISSION_REASON);
  const emitBlock = financeWriteBlock(write, CREDIT_NOTE_EMIT_PERMISSION_REASON);
  // Sin permiso de escritura, el motivo del permiso manda sobre el del CFDI.
  // Solo el timbrado sin confirmar bloquea: una nota timbrada se cancela
  // cancelando antes su CFDI ante el SAT (nucleo-erp#1885).
  const cfdiCancelBlockReason = getCreditNoteCancelBlockReason(nota);
  // Borrador anterior a nucleo-erp#1549 que no cuadra: no se emite.
  const breakdownBlockReason = getCreditNoteBreakdownBlockReason(nota);

  const items: ActionMenuItem[] = [
    { label: "Ver detalle", icon: ViewIcon, onSelect: () => onViewDetail(id) },
    // Emitir y eliminar SOLO sobre borradores: son las dos salidas de un
    // documento que todavía no tiene efecto contable. El backend impone lo
    // mismo (un DELETE sobre una `Emitida` responde 400). Sin el permiso de
    // escritura (`E-FIN-FACTURAS`), las acciones se muestran deshabilitadas con
    // su motivo, convención de este módulo.
    {
      label: "Emitir nota",
      icon: CheckCircleIcon,
      onSelect: () => onEmitir(id),
      visible: isDraft,
      disabled: emitBlock.disabled || breakdownBlockReason !== null,
      description: emitBlock.disabled
        ? emitBlock.description
        : (breakdownBlockReason ?? undefined),
    },
    // Cancelar sobre lo que aún puede cancelarse. Sobre una `Emitida` devuelve
    // el importe a la cuenta por cobrar y, si está timbrada, cancela antes su
    // CFDI ante el SAT; sobre un `Borrador` lo archiva sin tocar saldos. Con un
    // timbrado pendiente se muestra deshabilitado con su motivo.
    {
      label: "Cancelar nota",
      icon: BanIcon,
      onSelect: () => onCancel(id),
      visible: estatus !== "Cancelada",
      disabled: writeBlock.disabled || cfdiCancelBlockReason !== null,
      description: writeBlock.disabled
        ? writeBlock.description
        : (cfdiCancelBlockReason ?? undefined),
    },
    // Una nota ya `Cancelada` con su CFDI vigente: solo falta cancelarlo ante
    // el SAT (mismo endpoint; no toca la cuenta por cobrar ni la póliza).
    {
      label: CANCEL_CANCELLED_CREDIT_NOTE_CFDI_LABEL,
      icon: BanIcon,
      onSelect: () => onCancelCfdi(id),
      visible: isCancelledCreditNoteCfdiOffered(nota),
      disabled: writeBlock.disabled || cfdiCancelBlockReason !== null,
      description: writeBlock.disabled
        ? writeBlock.description
        : (cfdiCancelBlockReason ?? undefined),
    },
    {
      label: "Eliminar borrador",
      icon: DeleteIcon,
      onSelect: () => onDelete(id),
      visible: isDraft,
      disabled: writeBlock.disabled,
      description: writeBlock.description,
    },
  ];

  return (
    <FolioActionMenu
      folio={getNotaLabel(nota)}
      items={items}
      status={
        <StatusBadge status={getCreditNoteCfdiState(nota)} config={CREDIT_NOTE_CFDI_STATE_CONFIG} />
      }
    />
  );
}

// ── Columnas ──────────────────────────────────────────────────────────────────

const columnHelper = createColumnHelper<NotaCreditoListRow>();

/** Importe de la nota en la moneda de su factura (`moneda_nombre` = código ISO). */
const creditNoteAmountColumn = (
  field: "subtotal" | "impuestos" | "total",
  header: string,
  strong = false,
) =>
  amountColumn<NotaCreditoListRow>({
    id: field,
    header,
    getAmount: (row) => row[field],
    getCurrency: (row) => row.moneda_nombre,
    strong,
  });

/**
 * Columnas del listado de notas de crédito, con el formato de Facturación. No
 * reciben nada: los callbacks del menú llegan por `CreditNoteRowActionsProvider`,
 * así una acción no remonta las celdas.
 *
 * El accessor de un campo que puede ser `null` devuelve `""`: un `null` en la
 * primera fila sacaría la columna de la búsqueda global (ver la nota de
 * `getColumnCanGlobalFilter` en `DataTable`). Los importes van como los manda el
 * backend, sin recalcular. Desde nucleo-erp#1549 `subtotal + impuestos` debe dar
 * `total`, pero una nota anterior puede traerlos en cero con un `total` mayor
 * (ver `creditNoteBreakdown`).
 *
 * Las siete visibles suman 1217px, el ancho de la tabla a 1440px con el menú
 * lateral contraído (EC-1070), igual que en Facturación.
 */
export const getCreditNoteColumns = () =>
  [
    // Fecha de emisión + factura + estatus en una sola celda.
    columnHelper.accessor((row) => row.fecha_emision ?? "", {
      id: "fecha_emision",
      header: "Fecha / Factura",
      size: 210,
      cell: (info) => {
        const nota = info.row.original;
        return (
          <div className="flex flex-col gap-0.5 text-[13px] leading-tight">
            <span className="text-slate-700 dark:text-slate-200 tabular-nums">
              {formatShortCalendarDate(nota.fecha_emision)}
            </span>
            <span className="flex items-center gap-1.5">
              <FolioLink
                href={invoiceDetailHref(nota.factura, "credit-notes")}
                title="Ver detalle de la factura"
                className="whitespace-nowrap font-mono text-xs font-semibold"
                plainClassName="text-slate-600 dark:text-slate-300"
              >
                {getFacturaLabel(nota)}
              </FolioLink>
              <StatusBadge status={nota.estatus} config={NOTA_CREDITO_ESTATUS_CONFIG} />
            </span>
          </div>
        );
      },
    }),
    // Folio (menú de la fila) con el estado del CFDI debajo.
    columnHelper.accessor((row) => getNotaLabel(row), {
      id: "folio",
      header: "Nota / CFDI",
      size: 195,
      cell: (info) => <CreditNoteFolioCell nota={info.row.original} />,
    }),
    // Ocultas: mantienen estatus, CFDI y factura en la búsqueda global.
    columnHelper.accessor("estatus", {
      header: "Estatus",
      meta: { hiddenByDefault: true },
      cell: (info) => (
        <StatusBadge status={info.getValue()} config={NOTA_CREDITO_ESTATUS_CONFIG} />
      ),
    }),
    // Estado del CFDI de egreso (`getCreditNoteCfdiState`): independiente del
    // estatus. El valor es el rótulo, así que la búsqueda global lo encuentra.
    columnHelper.accessor((row) => getCreditNoteCfdiStateLabel(row), {
      id: "cfdi",
      header: "CFDI",
      meta: { hiddenByDefault: true },
      cell: (info) => (
        <StatusBadge
          status={getCreditNoteCfdiState(info.row.original)}
          config={CREDIT_NOTE_CFDI_STATE_CONFIG}
        />
      ),
    }),
    columnHelper.accessor((row) => getFacturaLabel(row), {
      id: "factura_folio",
      header: "Factura",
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
    creditNoteAmountColumn("subtotal", "Subtotal"),
    creditNoteAmountColumn("impuestos", "IVA"),
    creditNoteAmountColumn("total", "Total", true),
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
    columnHelper.accessor((row) => row.motivo ?? "", {
      id: "motivo",
      header: "Motivo",
      meta: { hiddenByDefault: true },
      cell: (info) => (
        <span className="text-[13px] text-slate-600 dark:text-slate-300">
          {info.getValue() || "—"}
        </span>
      ),
    }),
    columnHelper.accessor((row) => row.moneda_nombre ?? "", {
      id: "moneda_nombre",
      header: "Moneda",
      meta: { hiddenByDefault: true },
    }),
  ] as ColumnDef<NotaCreditoListRow>[];

/**
 * Filtros de encabezado (estilo Excel), para `withHeaderFilters`:
 * - «Fecha / Factura» filtra por `estatus` (su badge), con ficha "Estatus: …".
 * - El folio filtra por `getCreditNoteCfdiState` (su badge), con ficha
 *   "CFDI: …": sus tres estados.
 *
 * Filtran en memoria lo que devolvió el servidor. Cliente y vendedor NO van
 * aquí: son del servidor y viven solo en la barra (`DocumentListFilters`).
 */
export const getCreditNoteHeaderFilters = (): Partial<
  Record<string, HeaderFilterSpec<NotaCreditoListRow>>
> => ({
  fecha_emision: {
    type: "options",
    filterLabel: "estatus",
    get: (r) => r.estatus,
    options: optionsFromConfig(NOTA_CREDITO_ESTATUS_CONFIG),
  },
  folio: {
    type: "options",
    filterLabel: "CFDI",
    get: (r) => getCreditNoteCfdiState(r),
    options: optionsFromConfig(CREDIT_NOTE_CFDI_STATE_CONFIG),
  },
});
