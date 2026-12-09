"use client";

import { ColumnDef } from "@tanstack/react-table";
import { createContext, useContext } from "react";
import type { ActionMenuItem } from "@/src/components/ActionMenu";
import { FolioActionMenu } from "@/src/components/FolioActionMenu";
import { useCanActAsMesaControl } from "@/src/hooks/useCanActAsMesaControl";
import {
  MESA_CONTROL_AUTHORIZE_QUOTE_PERMISSION,
  MESA_CONTROL_REJECT_QUOTE_PERMISSION,
} from "@/src/constants/mesaControlActionPermissions";
import { CheckCircleIcon, RejectIcon, SyncIcon, ViewIcon } from "@/src/components/Icons";
import { MonthHeaderFilter } from "@/src/features/work-order-avances/components/WorkOrderHeaderFilters";
import { QuoteStatusBadge } from "@/src/features/quotes/components/QuoteColumns";
import { getQuoteClienteLabel } from "@/src/features/quotes/utils/quoteClienteLabel";
import {
  formatQuoteAmountOrDash,
  formatQuoteDateTime as formatOperationsQuoteDateTime,
} from "@/src/features/quotes/utils/quoteDetailsFormatters";
import {
  canAcceptQuoteChanges as canAcceptOperationsQuoteChangesStatus,
  canManageQuoteAuthorization as canManageOperationsQuoteAuthorization,
} from "../../quotes/utils/quoteStatusRules";
import { OperationsQuote } from "../interfaces/operations-quote.interface";
import {
  OperationsQuoteClienteHeaderFilter,
  OperationsQuoteEstatusHeaderFilter,
  OperationsQuoteImporteHeaderFilter,
  OperationsQuoteMonedaHeaderFilter,
  OperationsQuotePiezasHeaderFilter,
  OperationsQuoteVendedorHeaderFilter,
} from "./OperationsQuoteHeaderFilters";

/** Folio visible de la cotización: `#00295`. */
const getOperationsQuoteFolio = (operationsQuote: OperationsQuote): string =>
  `#${String(operationsQuote.id).padStart(5, "0")}`;

// ─── Acciones de fila: los diálogos los posee la VISTA, no la celda ───────────
// Una celda se desmonta al ordenar, paginar o filtrar, y autorizar o rechazar
// saca la cotización del listado (mesa de control solo trae estatus 2 y 5): un
// diálogo dentro de ella se perdería a media operación. La celda solo PIDE la
// acción; `OperationsQuoteList` monta los diálogos
// (`OperationsQuoteActionDialogs`). Va por contexto para que las columnas
// (`getOperationsQuoteColumns`) no cambien entre renders.
export type OperationsQuoteRowAction =
  | "view"
  | "authorize"
  | "reject"
  | "acceptChanges"
  | "rejectChanges";

/** Acciones con mutación propia (todas salvo "ver"). */
export type OperationsQuoteMutatingAction = Exclude<OperationsQuoteRowAction, "view">;

/**
 * Ids de cotización con una acción EN CURSO, por acción. Los calcula UNA vez
 * `OperationsQuoteList` (`useMutationState`) en vez de una suscripción a la
 * caché de mutaciones por celda y por acción.
 */
export type OperationsQuoteRowBusy = Record<OperationsQuoteMutatingAction, number[]>;

interface OperationsQuoteRowActionsContextValue {
  requestAction: (action: OperationsQuoteRowAction, operationsQuote: OperationsQuote) => void;
  busy: OperationsQuoteRowBusy;
}

const OperationsQuoteRowActionsContext =
  createContext<OperationsQuoteRowActionsContextValue | null>(null);

export const OperationsQuoteRowActionsProvider = OperationsQuoteRowActionsContext.Provider;

function useOperationsQuoteRowActions() {
  const value = useContext(OperationsQuoteRowActionsContext);
  if (!value) {
    throw new Error(
      "getOperationsQuoteColumns debe renderizarse dentro de un OperationsQuoteRowActionsProvider (ver OperationsQuoteList)."
    );
  }
  return value;
}

const OperationsQuoteIdCell = ({
  operationsQuote,
}: {
  operationsQuote: OperationsQuote;
}) => {
  const { requestAction, busy } = useOperationsQuoteRowActions();
  const isAuthorizingOperationsQuote = busy.authorize.includes(operationsQuote.id);
  const isRejectingOperationsQuote = busy.reject.includes(operationsQuote.id);
  const isAcceptingChangesOperationsQuote = busy.acceptChanges.includes(operationsQuote.id);
  const isRejectingChangesOperationsQuote = busy.rejectChanges.includes(operationsQuote.id);

  // Autorizar/aceptar y rechazar (también los cambios) son acciones de Mesa de
  // Control: las decide `es_mesa_control` de la sesión, la misma regla que el
  // backend (EC-943). Cada una conserva su código solo como respaldo.
  const canApprove = useCanActAsMesaControl(MESA_CONTROL_AUTHORIZE_QUOTE_PERMISSION);
  const canReject = useCanActAsMesaControl(MESA_CONTROL_REJECT_QUOTE_PERMISSION);
  const canAuthorizeOperationsQuote =
    canManageOperationsQuoteAuthorization(operationsQuote.estatus);
  const canAcceptOperationsQuoteChanges = canAcceptOperationsQuoteChangesStatus(
    operationsQuote.estatus
  );

  const handleOpenAuthorizeDialog = () => {
    if (!canAuthorizeOperationsQuote) return;
    requestAction("authorize", operationsQuote);
  };

  const handleOpenRejectDialog = () => {
    if (!canAuthorizeOperationsQuote) return;
    requestAction("reject", operationsQuote);
  };

  const handleOpenAcceptChangesDialog = () => {
    if (!canAcceptOperationsQuoteChanges) return;
    requestAction("acceptChanges", operationsQuote);
  };

  const handleOpenRejectChangesDialog = () => {
    if (!canAcceptOperationsQuoteChanges) return;
    requestAction("rejectChanges", operationsQuote);
  };

  const items: ActionMenuItem[] = [
    {
      label: "Ver detalles",
      icon: ViewIcon,
      onSelect: () => requestAction("view", operationsQuote),
    },
    {
      // `visible` combina la regla de NEGOCIO (estatus de la cotización) con
      // ser Mesa de Control.
      label: "Autorizar",
      icon: CheckCircleIcon,
      onSelect: handleOpenAuthorizeDialog,
      disabled: isAuthorizingOperationsQuote || isRejectingOperationsQuote,
      visible: canApprove && canAuthorizeOperationsQuote,
    },
    {
      label: "Rechazar",
      icon: RejectIcon,
      onSelect: handleOpenRejectDialog,
      disabled: isRejectingOperationsQuote || isAuthorizingOperationsQuote,
      visible: canReject && canAuthorizeOperationsQuote,
    },
    {
      // Aceptar/rechazar CAMBIOS es la misma capacidad de aprobación sobre la
      // cotización, aplicada a una revisión: misma regla y mismos respaldos.
      label: "Aceptar cambios",
      icon: SyncIcon,
      onSelect: handleOpenAcceptChangesDialog,
      disabled:
        isAcceptingChangesOperationsQuote || isRejectingChangesOperationsQuote,
      visible: canApprove && canAcceptOperationsQuoteChanges,
    },
    {
      label: "Rechazar cambios",
      icon: RejectIcon,
      onSelect: handleOpenRejectChangesDialog,
      disabled:
        isRejectingChangesOperationsQuote || isAcceptingChangesOperationsQuote,
      visible: canReject && canAcceptOperationsQuoteChanges,
    },
  ];

  // El folio ES el menú de la fila (`FolioActionMenu`, EC-1071): azul porque
  // "Ver detalles" siempre está, y el estatus en palabra debajo.
  return (
    <FolioActionMenu
      folio={getOperationsQuoteFolio(operationsQuote)}
      items={items}
      status={<QuoteStatusBadge quote={operationsQuote} />}
    />
  );
};

/**
 * Columnas del listado de Mesa de Control, en MODO SERVIDOR (EC-1073):
 * `meta.serverSort` es el campo de `ordering` del backend y `meta.serverFilter`,
 * la clave del filtro en `operationsQuotesTable`; las opciones las pintan los
 * encabezados (`OperationsQuoteHeaderFilters`) desde `opciones/` o listas fijas.
 * C.P. no filtra ni ordena. No recibe nada: las acciones de fila llegan por
 * contexto (`OperationsQuoteRowActionsProvider`), y la lista la construye una
 * vez a nivel de módulo, como `getQuoteColumns()` en Ventas.
 *
 * Alineación con `meta.align` (piezas e importe a la derecha); sin clases
 * `text-*`/`w-full` en encabezados ni celdas.
 */
export const getOperationsQuoteColumns = (): ColumnDef<OperationsQuote>[] => [
  {
    // El folio filtra por estatus (su badge) y ordena por id.
    id: "id",
    accessorFn: getOperationsQuoteFolio,
    header: OperationsQuoteEstatusHeaderFilter,
    meta: { label: "Cotización", serverSort: "id", serverFilter: "estatus" },
    cell: ({ row }) => <OperationsQuoteIdCell operationsQuote={row.original} />,
  },
  // Cliente (EC-810): la celda pinta la convención única
  // (`getQuoteClienteLabel`) y el filtro va por id del cliente, no por texto.
  {
    id: "cliente_razon_social",
    accessorFn: (row) => row.cliente_razon_social ?? "",
    header: OperationsQuoteClienteHeaderFilter,
    meta: { label: "Razón social", serverSort: "cliente__razon_social", serverFilter: "cliente" },
    cell: ({ row }) => (
      <span
        className={
          row.original.cliente == null
            ? "text-slate-400 dark:text-slate-500"
            : "text-slate-600 dark:text-slate-300"
        }
      >
        {getQuoteClienteLabel(row.original)}
      </span>
    ),
  },
  {
    accessorKey: "piezas",
    header: OperationsQuotePiezasHeaderFilter,
    meta: { align: "right", label: "Piezas", serverSort: "piezas", serverFilter: "rango_piezas" },
    size: 110,
    cell: ({ row }) => (
      <span className="tabular-nums text-slate-500 dark:text-slate-400">{row.original.piezas}</span>
    ),
  },
  {
    // Mes de alta (`?mes=AAAA-MM`, los últimos 24 en la hora de México):
    // la tabla lo traduce a `fecha_desde`/`fecha_hasta`.
    accessorKey: "created_at",
    header: MonthHeaderFilter,
    meta: { label: "Fecha", serverSort: "created_at", serverFilter: "mes" },
    cell: ({ row }) => (
      <span className="text-slate-600 dark:text-slate-300">
        {formatOperationsQuoteDateTime(row.original.created_at, "d MMM yyyy, HH:mm")}
      </span>
    ),
  },
  {
    id: "vendedor",
    accessorFn: (operationsQuote) => operationsQuote.vendedor_nombre ?? "",
    header: OperationsQuoteVendedorHeaderFilter,
    meta: { label: "Vendedor", serverSort: "vendedor_nombre", serverFilter: "vendedor" },
    cell: ({ row }) => (
      <span className="text-slate-600 dark:text-slate-300">
        {row.original.vendedor_nombre || "—"}
      </span>
    ),
  },
  {
    // C.P. de envío tal como se capturó (puede venir sucio): sin filtro ni orden.
    id: "codigo_postal",
    accessorFn: (operationsQuote) => operationsQuote.codigo_postal ?? "",
    header: "C.P.",
    meta: { label: "C.P." },
    cell: ({ row }) => (
      <span className="text-slate-500 dark:text-slate-400">
        {row.original.codigo_postal?.trim() ? row.original.codigo_postal : "—"}
      </span>
    ),
  },
  {
    // Ordena agrupando por moneda (backend, EC-811). El rango solo filtra con
    // una moneda elegida (`OperationsQuoteImporteHeaderFilter`).
    accessorKey: "importe_sin_iva",
    header: OperationsQuoteImporteHeaderFilter,
    meta: {
      align: "right",
      label: "Importe sin IVA",
      serverSort: "importe_sin_iva",
      serverFilter: "rango_importe",
    },
    cell: ({ row }) => (
      <span className="tabular-nums text-slate-500 dark:text-slate-400">
        {formatQuoteAmountOrDash(row.original.importe_sin_iva, row.original.moneda_codigo)}
      </span>
    ),
  },
  {
    id: "moneda_codigo",
    accessorFn: (operationsQuote) => operationsQuote.moneda_codigo ?? "",
    header: OperationsQuoteMonedaHeaderFilter,
    meta: { label: "Moneda", serverSort: "moneda_codigo", serverFilter: "moneda" },
    size: 100,
    cell: ({ row }) => (
      <span className="text-slate-500 dark:text-slate-400">
        {row.original.moneda_codigo || "—"}
      </span>
    ),
  },
];
