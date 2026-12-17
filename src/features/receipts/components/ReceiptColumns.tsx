"use client";

import type { ComponentProps } from "react";
import { useSearchParams } from "next/navigation";
import { createColumnHelper, type Column, type ColumnDef } from "@tanstack/react-table";
import { ColumnHeaderDateRangeFilter } from "@/src/components/ColumnHeaderDateRangeFilter";
import { FilterHeader, type ColumnFilterOption } from "@/src/components/ColumnHeaderFilter";
import { FolioButton } from "@/src/components/FolioButton";
import { tipoCompraLabel } from "@/src/features/purchase-orders/constants/purchaseOrderTipoCompra";
import { ALL_FILTER_OPTION } from "@/src/utils/columnFilterOptions";
import { formatShortDate } from "@/src/utils/formatDate";
import { getMexicoTimeHHMM, MEXICO_TIME_ZONE } from "@/src/utils/mexicoTime";
import { receiptFacturas, type Receipt, type ReceiptsFiltros } from "../interfaces/receipt.interface";
import { HoverCard } from "@radix-ui/themes";
import { getReceiptEstatusLabel, RECEIPT_STATUS_CONFIG } from "../constants/receiptStatus";
import { receiptTipoOrigenLabel } from "../constants/receiptOrigin";
import {
  RECEIPT_TAB_ESTATUS,
  SIN_PEDIDO,
  SIN_PROVEEDOR,
  type ReceiptTab,
} from "../constants/receiptsTables";
import { useReceiptsFiltros } from "../hooks/useReceiptsTable";
import {
  receiptInspeccionLabel,
  receiptPedidosText,
} from "../utils/receiptInspeccion";
import { readReceiptsListParam, RECEIPTS_LIST_PARAM } from "../utils/receiptsListQuery";
import { exportNum } from "@/src/utils/listExport";
import { PedidoFolioLink } from "@/src/features/orders/components/PedidoFolioLink";
import { FolioLink } from "@/src/components/FolioLink";
import { purchaseOrderDetailHref } from "@/src/features/purchase-orders/constants/purchaseOrderDetailOrigins";
import { productionOrderDetailHref } from "@/src/features/production-orders/constants/productionOrderDetailOrigins";
import { ReceiptStatusTracker } from "./ReceiptStatusTracker";

const columnHelper = createColumnHelper<Receipt>();

type ReceiptColumn = Column<Receipt, unknown>;

/** Folio de lo que se recibió: la OC, la OP o la SM. */
export const receiptOrigenFolio = (r: Receipt): string =>
  r.orden_compra_folio ?? r.op_folio ?? r.salida_maquila_folio ?? "";

/** "Jesús Alberto Ibarra Morales" → "Jesús Ibarra": nombre y primer apellido. */
const nombreCorto = (nombre: string): string => {
  const p = nombre.trim().split(/\s+/);
  if (p.length <= 2) return p.join(" ");
  return `${p[0]} ${p[p.length - 2]}`;
};

const ORIGEN_TONE: Record<string, string> = {
  OC: "bg-fuchsia-50 text-fuchsia-700 ring-fuchsia-200 dark:bg-fuchsia-500/10 dark:text-fuchsia-300 dark:ring-fuchsia-500/30",
  OP: "bg-purple-50 text-purple-700 ring-purple-200 dark:bg-purple-500/10 dark:text-purple-300 dark:ring-purple-500/30",
  SM: "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30",
};

// ── Opciones de los filtros de encabezado (fijas o de `filtros/`, nunca de las
//    filas: la tabla solo tiene la página actual) ───────────────────────────

/** Los estatus de una pestaña, con su punto de color. */
const estatusOptions = (tab: ReceiptTab): ColumnFilterOption[] => [
  ALL_FILTER_OPTION,
  ...RECEIPT_TAB_ESTATUS[tab].map((estatus) => {
    const label = getReceiptEstatusLabel(Number(estatus));
    return { value: estatus, label, dotClassName: RECEIPT_STATUS_CONFIG[label]?.dot };
  }),
];

/**
 * `SM` trae todo lo que regresó de maquila: las recepciones de una SM de OB/OR
 * y también las de OP con SM, que además salen en "Orden de Producción".
 */
const TIPO_ORIGEN_OPTIONS: ColumnFilterOption[] = [
  ALL_FILTER_OPTION,
  { value: "OC", label: receiptTipoOrigenLabel("OC") },
  { value: "OP", label: receiptTipoOrigenLabel("OP") },
  { value: "SM", label: "Regreso de maquila (incluye OP)" },
];

const RECHAZOS_OPTIONS: ColumnFilterOption[] = [
  ALL_FILTER_OPTION,
  { value: "true", label: "Con rechazos" },
  { value: "false", label: "Sin rechazos" },
];

/** Cada filtro de catálogo: su opción "sin …", siempre disponible, y las de `filtros/`. */
const CATALOGOS = {
  pedido: {
    none: { value: SIN_PEDIDO, label: "Sin pedido" },
    options: (filtros: ReceiptsFiltros) =>
      filtros.pedidos.map(({ id, folio }) => ({ value: String(id), label: folio || `#${id}` })),
  },
  proveedor: {
    none: { value: SIN_PROVEEDOR, label: "Interno (sin proveedor)" },
    options: (filtros: ReceiptsFiltros) =>
      filtros.proveedores.map(({ id, nombre }) => ({ value: String(id), label: nombre || `#${id}` })),
  },
};

function CatalogoHeader({
  column,
  title,
  catalogo,
}: {
  column: ReceiptColumn;
  title: string;
  catalogo: keyof typeof CATALOGOS;
}) {
  const { data, isLoading, isInitialError } = useReceiptsFiltros();
  const { none, options } = CATALOGOS[catalogo];
  return (
    <FilterHeader
      title={title}
      column={column}
      options={[ALL_FILTER_OPTION, none, ...(data ? options(data) : [])]}
      label={catalogo}
      searchable={{ placeholder: `Buscar ${catalogo}…` }}
      isLoading={isLoading}
      isError={isInitialError}
    />
  );
}

/**
 * Enlace al pedido que lleva la vista actual de Recepciones, para que "Volver"
 * regrese a ella. La lee de la URL y no de las columnas: si cambiaran con cada
 * filtro, se remontarían los encabezados y sus menús.
 */
function ReceiptPedidoLink(props: Omit<ComponentProps<typeof PedidoFolioLink>, "from" | "query">) {
  const listQuery = readReceiptsListParam(useSearchParams().toString());
  return (
    <PedidoFolioLink
      {...props}
      from="receipts"
      query={listQuery ? { [RECEIPTS_LIST_PARAM]: listQuery } : undefined}
    />
  );
}

const ORIGEN_FOLIO_TYPOGRAPHY = "whitespace-nowrap font-mono text-[13px] font-semibold";
const ORIGEN_FOLIO_PLAIN = "text-slate-800 dark:text-slate-100";

/**
 * Folio del documento de origen (EC-1124): el de una OC enlaza a su detalle y
 * el de una OP (directa o de maquila) al suyo, con `?from=receipts` y la vista
 * actual en `?lista=` para que "Volver" regrese a ella. `FolioLink` lo deja en
 * texto plano sin acceso a esa ruta: Recepciones no implica abrir la OC
 * (`R-COMPRAS-OC`) ni la OP (`R-PRODUCCION-OP`). El folio de una SM de OB/OR
 * queda en texto: la respuesta no trae el id de su origen.
 */
function ReceiptOrigenFolio({ receipt, folio }: { receipt: Receipt; folio: string }) {
  const listQuery = readReceiptsListParam(useSearchParams().toString());
  if (receipt.orden_compra !== null && receipt.orden_compra_folio) {
    return (
      <FolioLink
        href={purchaseOrderDetailHref(receipt.orden_compra, "receipts", { listQuery })}
        className={ORIGEN_FOLIO_TYPOGRAPHY}
        plainClassName={ORIGEN_FOLIO_PLAIN}
        title="Ver orden de compra"
      >
        {receipt.orden_compra_folio}
      </FolioLink>
    );
  }
  if (receipt.op !== null && receipt.op_folio) {
    return (
      <FolioLink
        href={productionOrderDetailHref(
          receipt.op,
          "receipts",
          listQuery ? { [RECEIPTS_LIST_PARAM]: listQuery } : undefined,
        )}
        className={ORIGEN_FOLIO_TYPOGRAPHY}
        plainClassName={ORIGEN_FOLIO_PLAIN}
        title="Ver orden de producción"
      >
        {receipt.op_folio}
      </FolioLink>
    );
  }
  return <span className={`${ORIGEN_FOLIO_TYPOGRAPHY} ${ORIGEN_FOLIO_PLAIN}`}>{folio || "—"}</span>;
}

/**
 * Columnas de una pestaña de Recepciones (WMS) en MODO SERVIDOR:
 * `meta.serverSort` es el campo de `ordering` y `meta.serverFilter` la clave
 * del filtro (`RECEIPT_TABLES`). Pedido y Piezas no se ordenan: el backend no
 * ordena por ellos.
 *
 * Sin columna de acciones: la única acción es ver el detalle y vive en el folio
 * (`onViewDetail`; el diálogo, uno solo, está en `ReceiptView`). El seguimiento
 * del estatus va bajo el folio; en Canceladas, que solo tiene un estatus, el
 * encabezado no lo filtra.
 */
export const getReceiptColumns = ({
  tab,
  onViewDetail,
}: {
  tab: ReceiptTab;
  onViewDetail: (receiptId: number) => void;
}) =>
  [
    // ── Recepción: folio + seguimiento del estatus ─────────────────────
    columnHelper.display({
      id: "folio",
      // El seguimiento mide 160px: con el ancho por defecto (150) se encima con
      // la columna de al lado en pantallas chicas.
      size: 200,
      meta: {
        label: "Recepción",
        serverSort: "folio",
        serverFilter: tab === "canceladas" ? undefined : "estatus",
      },
      header: ({ column }) => (
        <FilterHeader title="Recepción" column={column} options={estatusOptions(tab)} label="estatus" />
      ),
      cell: ({ row }) => (
        <span className="flex flex-col items-start gap-1">
          <FolioButton folio={row.original.folio} onClick={() => onViewDetail(row.original.id)} />
          <ReceiptStatusTracker receipt={row.original} />
        </span>
      ),
    }),

    // ── Fecha: cuándo y quién la registró ──────────────────────────────
    columnHelper.display({
      id: "fecha_recepcion",
      meta: { label: "Fecha", serverSort: "fecha_recepcion" },
      header: () => (
        <div className="flex items-center gap-1.5">
          <span>Fecha</span>
          <ColumnHeaderDateRangeFilter
            label="fecha de recepción"
            fromKey="fecha_desde"
            toKey="fecha_hasta"
          />
        </div>
      ),
      cell: ({ row }) => (
        <span className="flex flex-col items-start leading-tight">
          <span className="whitespace-nowrap text-sm tabular-nums text-slate-700 dark:text-slate-200">
            {row.original.fecha_recepcion
              ? formatShortDate(row.original.fecha_recepcion, { timeZone: MEXICO_TIME_ZONE })
              : "—"}
            {row.original.fecha_recepcion?.includes("T") &&
              ` · ${getMexicoTimeHHMM(row.original.fecha_recepcion)}`}
          </span>
          {row.original.usuario_nombre && (
            <span
              className="mt-0.5 max-w-40 truncate text-[11px] text-slate-500 dark:text-slate-400"
              title={`Registró: ${row.original.usuario_nombre}`}
            >
              por {nombreCorto(row.original.usuario_nombre)}
            </span>
          )}
        </span>
      ),
    }),

    // ── Pedido(s) ligado(s): el principal + "+N" ──────────────────────
    // El filtro busca en todos los ligados, también los del "+N".
    columnHelper.display({
      id: "pedido",
      meta: { label: "Pedido", serverFilter: "pedido" },
      header: ({ column }) => <CatalogoHeader column={column} title="Pedido" catalogo="pedido" />,
      cell: ({ row }) => {
        const pedidos = row.original.pedidos ?? [];
        if (pedidos.length === 0)
          return (
            <span className="text-sm text-slate-300 dark:text-slate-600">
              —
            </span>
          );
        const [principal, ...otros] = pedidos;
        return (
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <ReceiptPedidoLink
              pedidoId={principal.id}
              folio={principal.folio}
              className="font-mono text-[13px] font-semibold"
              plainClassName="text-slate-700 dark:text-slate-200"
            />
            {otros.length > 0 && (
              // Hover (y toque/foco) con los demás pedidos como links.
              <HoverCard.Root openDelay={100} closeDelay={150}>
                <HoverCard.Trigger>
                  <button
                    type="button"
                    aria-label={`Otros pedidos: ${receiptPedidosText(otros)}`}
                    className="rounded-full bg-slate-100 dark:bg-white/10 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-sky-100 hover:text-sky-700 dark:hover:bg-sky-500/20 dark:hover:text-sky-300 cursor-pointer"
                  >
                    +{otros.length}
                  </button>
                </HoverCard.Trigger>
                <HoverCard.Content size="1" side="bottom" align="start" maxWidth="240px">
                  <p className="mb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    También ligada a
                  </p>
                  <ul className="space-y-1">
                    {otros.map((p) => (
                      <li key={p.id}>
                        <ReceiptPedidoLink
                          pedidoId={p.id}
                          folio={p.folio}
                          className="font-mono text-[13px] font-semibold"
                          plainClassName="text-slate-700 dark:text-slate-200"
                        />
                      </li>
                    ))}
                  </ul>
                </HoverCard.Content>
              </HoverCard.Root>
            )}
          </span>
        );
      },
    }),

    // ── Origen: tipo + folio (+ MP/PT o el origen de la SM) ───────────
    columnHelper.display({
      id: "origen",
      meta: { label: "Origen", serverSort: "tipo_origen", serverFilter: "tipo_origen" },
      header: ({ column }) => (
        <FilterHeader
          title="Origen"
          column={column}
          options={TIPO_ORIGEN_OPTIONS}
          label="tipo de origen"
        />
      ),
      cell: ({ row }) => {
        const r = row.original;
        const folio = receiptOrigenFolio(r);
        const detalle =
          r.tipo_origen === "SM"
            ? r.salida_maquila_origen_folio &&
              `de ${r.salida_maquila_origen_folio}`
            : r.orden_compra_tipo_compra
              ? tipoCompraLabel(r.orden_compra_tipo_compra)
              : r.salida_maquila_folio
                ? `regreso de ${r.salida_maquila_folio}`
                : null;
        return (
          <span className="flex items-center gap-2 min-w-0">
            <span
              title={receiptTipoOrigenLabel(r.tipo_origen)}
              className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold ring-1 ring-inset ${
                ORIGEN_TONE[r.tipo_origen] ??
                "bg-slate-100 text-slate-600 ring-slate-200"
              }`}
            >
              {r.tipo_origen}
            </span>
            <span className="flex min-w-0 flex-col leading-tight">
              <ReceiptOrigenFolio receipt={r} folio={folio} />
              {detalle && (
                <span className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                  {detalle}
                </span>
              )}
            </span>
          </span>
        );
      },
    }),

    // ── Proveedor / almacén destino ───────────────────────────────────
    // Remisión y factura van aquí, bajo el proveedor que las emitió.
    columnHelper.display({
      id: "proveedor_nombre",
      meta: {
        label: "Proveedor / Almacén",
        serverSort: "proveedor__nombre",
        serverFilter: "proveedor",
      },
      header: ({ column }) => (
        <CatalogoHeader column={column} title="Proveedor / Almacén" catalogo="proveedor" />
      ),
      cell: ({ row }) => {
        const r = row.original;
        return (
          <span className="flex min-w-0 max-w-56 flex-col leading-tight">
            <span
              className={`truncate text-sm ${
                r.proveedor_nombre
                  ? "font-medium text-slate-800 dark:text-slate-100"
                  : "italic text-slate-400"
              }`}
              title={r.proveedor_nombre ?? undefined}
            >
              {r.proveedor_nombre || "Interno"}
            </span>
            <span className="mt-0.5 inline-flex items-center gap-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                className="h-3 w-3 shrink-0"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M3 21V9l9-6 9 6v12M7 21v-8h10v8" />
              </svg>
              {r.almacen_nombre || "—"}
            </span>
            {(r.remision || receiptFacturas(r).length > 0) && (
              <span className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                {r.remision && (
                  <>
                    Rem.{" "}
                    <b className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                      {r.remision}
                    </b>
                  </>
                )}
                {r.remision && receiptFacturas(r).length > 0 && " · "}
                {receiptFacturas(r).length > 0 && (
                  <>
                    Fact.{" "}
                    <b
                      className="font-mono font-semibold text-slate-700 dark:text-slate-200"
                      title={receiptFacturas(r).join(", ")}
                    >
                      {receiptFacturas(r).join(", ")}
                    </b>
                  </>
                )}
              </span>
            )}
          </span>
        );
      },
    }),

    // ── Piezas recibidas + resultado de calidad ───────────────────────
    columnHelper.display({
      id: "piezas",
      meta: { label: "Piezas", align: "right", serverFilter: "con_rechazos" },
      header: ({ column }) => (
        <FilterHeader
          title="Piezas"
          column={column}
          options={RECHAZOS_OPTIONS}
          label="rechazos"
          menuAlign="end"
        />
      ),
      cell: ({ row }) => {
        const r = row.original;
        const piezas = exportNum(r.piezas_recibidas);
        const renglones = r.renglones ?? 0;
        const inspeccionada = Boolean(r.inspeccion_estado);
        const rechazadas = exportNum(r.piezas_rechazadas);
        return (
          <span className="flex flex-col items-end leading-tight tabular-nums">
            <span className="text-sm font-bold text-slate-800 dark:text-slate-100">
              {piezas.toLocaleString("es-MX", { maximumFractionDigits: 4 })}{" "}
              <span className="text-[11px] font-normal text-slate-400">
                pzas
              </span>
            </span>
            {renglones > 0 && (
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {renglones} {renglones === 1 ? "renglón" : "renglones"}
              </span>
            )}
            {inspeccionada && (
              <span
                className="mt-0.5 text-[11px] font-semibold"
                title={receiptInspeccionLabel(r.inspeccion_estado)}
              >
                <span className="text-emerald-600 dark:text-emerald-400">
                  ✓ {exportNum(r.piezas_aprobadas)}
                </span>
                {rechazadas > 0 && (
                  <span className="ml-1.5 text-rose-600 dark:text-rose-400">
                    ✕ {rechazadas}
                  </span>
                )}
              </span>
            )}
          </span>
        );
      },
    }),
  ] as ColumnDef<Receipt, unknown>[];
