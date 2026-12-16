"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { createColumnHelper, type Column, type ColumnDef } from "@tanstack/react-table";
import { ColumnHeaderDateRangeFilter } from "@/src/components/ColumnHeaderDateRangeFilter";
import { FilterHeader, useColumnServerFilter, type ColumnFilterOption } from "@/src/components/ColumnHeaderFilter";
import { FolioButton } from "@/src/components/FolioButton";
import { StatusBadge, type StatusBadgeConfigEntry } from "@/src/components/StatusBadge";
import { textOrDash } from "@/src/components/DetailDialogPrimitives";
import { ALL_FILTER_OPTION, pinActiveFilterOption } from "@/src/utils/columnFilterOptions";
import { formatLocalDate } from "@/src/utils/formatDate";
import { SIN_PEDIDO, SIN_PROVEEDOR } from "@/src/features/receipts/constants/receiptsTables";
import { QUALITY_TIPO_LABEL, QUALITY_TIPO_ORIGEN_CFG } from "../constants/qualityResultado";
import { useQualityInspectionsFiltros } from "../hooks/useQualityInspectionsTable";
import { QUALITY_LIST_PARAM, readQualityListParam } from "../utils/qualityListQuery";
import { useQualityFilterMemory } from "./QualityFilterMemory";
import Link from "next/link";
import { DropdownMenu } from "@radix-ui/themes";
import { MENU_ITEM_HIGHLIGHT_CLASS } from "@/src/components/menuItemStyles";
import { useRouteAccess } from "@/src/hooks/useRouteAccess";
import { pedidoDetailHref, pedidoDetailPath } from "@/src/features/orders/constants/pedidoDetailOrigins";
import { PedidoFolioLink } from "@/src/features/orders/components/PedidoFolioLink";
import type {
  QualityInspection,
  QualityInspectionsFiltros,
  QualityPedidoRef,
  QualityPendingReception,
} from "../interfaces/quality-inspection.interface";

/**
 * Fila plana de "Por inspeccionar": la tabla filtra, busca y ordena en memoria
 * por sus campos.
 */
export interface QualityPendingRow {
  reception: QualityPendingReception;
  id: number;
  folio: string;
  /** Folios de pedido unidos, para buscar y filtrar. */
  pedido: string;
  pedidos: QualityPedidoRef[];
  tipo_origen: string;
  proveedor_nombre: string;
  /** Folio de lo que originó la recepción: OC, OP o SM. */
  origen: string;
  almacen: string;
  fecha_recepcion: string;
  piezas: number;
  renglones: number;
}

/** Pedidos de la recepción, el principal primero; `pedido_id` solo si aún no llega el arreglo (#1272). */
export const qualityPedidos = (x: {
  pedidos?: QualityPedidoRef[];
  pedido_id?: number | null;
  pedido_folio?: string | null;
}): QualityPedidoRef[] =>
  x.pedidos ?? (x.pedido_id ? [{ id: x.pedido_id, folio: x.pedido_folio ?? null }] : []);

/** Fila de "Inspeccionadas" (modo servidor): la comparten la tabla y la exportación. */
export interface QualityDoneRow {
  inspection: QualityInspection;
  id: number;
  recepcion_folio: string;
  pedidos: QualityPedidoRef[];
  tipo_origen: string;
  origen: string;
  proveedor_nombre: string;
  inspector: string;
  fecha: string;
  estado: string;
  aprobadas: number;
  rechazadas: number;
  /** Casilla «Auditoría externa» del alta (nucleo-erp#1908); `false` si el backend no la manda. */
  auditoria_externa: boolean;
}

export const toQualityDoneRow = (inspection: QualityInspection): QualityDoneRow => ({
  inspection,
  id: inspection.id,
  recepcion_folio: inspection.recepcion_folio,
  pedidos: qualityPedidos(inspection),
  tipo_origen: inspection.tipo_origen,
  origen: inspection.origen_folio ?? "",
  proveedor_nombre: inspection.proveedor_nombre ?? "",
  inspector: inspection.inspector_nombre ?? "",
  fecha: inspection.fecha,
  estado: inspection.estado,
  // Anulada (EC-947): lo aprobado ya salió del almacén con la reversa. La
  // columna, su exportación y el orden del backend usan 0.
  aprobadas:
    inspection.estado === "anulada"
      ? 0
      : inspection.detalles.reduce((acc, d) => acc + (Number(d.cantidad_aprobada) || 0), 0),
  rechazadas: inspection.detalles.reduce((acc, d) => acc + (Number(d.cantidad_rechazada) || 0), 0),
  auditoria_externa: inspection.auditoria_externa === true,
});

const miles = (n: number) => n.toLocaleString("es-MX", { maximumFractionDigits: 2 });

/**
 * Parámetros del enlace al pedido con la vista actual, para que "Volver"
 * regrese a ella. La lee de la URL y no de las columnas, como en Recepciones.
 */
const useQualityPedidoQuery = (): Record<string, string> | undefined => {
  const listQuery = readQualityListParam(useSearchParams().toString());
  return listQuery ? { [QUALITY_LIST_PARAM]: listQuery } : undefined;
};

/**
 * Un pedido del menú "+N". Sin acceso a `/orders` (o mientras carga la sesión)
 * es texto, no un enlace: la regla de `PedidoFolioLink`. Va con
 * `aria-disabled` y no con `disabled`, que las flechas se saltan: se puede
 * recorrer y leer, pero elegirlo no hace nada.
 */
function PedidoMenuItem({ pedido, isPrincipal }: { pedido: QualityPedidoRef; isPrincipal: boolean }) {
  const { canOpen } = useRouteAccess();
  const query = useQualityPedidoQuery();
  const className =
    "flex items-center justify-between gap-3 rounded-lg px-2 py-1.5 font-mono text-sm font-semibold";
  const content = (
    <>
      {pedido.folio ?? `#${pedido.id}`}
      {isPrincipal && <span className="font-sans text-[10px] font-normal text-slate-500 dark:text-slate-400">principal</span>}
    </>
  );
  if (!canOpen(pedidoDetailPath(pedido.id))) {
    return (
      <DropdownMenu.Item
        aria-disabled
        onSelect={(event) => event.preventDefault()}
        // `!`: el color de Radix para lo resaltado lo haría ver como una acción.
        className={`${className} cursor-default! text-slate-600! dark:text-slate-300! data-highlighted:bg-slate-100! dark:data-highlighted:bg-white/10!`}
      >
        {content}
      </DropdownMenu.Item>
    );
  }
  return (
    <DropdownMenu.Item asChild>
      <Link
        href={pedidoDetailHref(pedido.id, "quality", query)}
        // El resaltado compartido de los menús (EC-1083), con `!`: sin él gana el
        // sólido de Radix y "principal" quedaba gris sobre índigo.
        className={`${className} cursor-pointer! text-slate-700! dark:text-slate-200! ${MENU_ITEM_HIGHLIGHT_CLASS}`}
      >
        {content}
      </Link>
    </DropdownMenu.Item>
  );
}

/**
 * Pedido(s) maestro(s): el principal enlazado al 360° y los demás, como "+N".
 * El permiso de Calidad no abre `/orders`: sin acceso, el folio es texto.
 */
const PedidoCell = ({ pedidos }: { pedidos: QualityPedidoRef[] }) => {
  const query = useQualityPedidoQuery();
  if (pedidos.length === 0) return <span className="text-xs text-slate-400" title="El origen no está ligado a un pedido">Sin pedido</span>;
  const [principal, ...resto] = pedidos;
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <PedidoFolioLink
        pedidoId={principal.id}
        folio={principal.folio}
        from="quality"
        query={query}
        className="font-mono text-sm font-semibold"
        plainClassName="text-slate-700 dark:text-slate-200"
      />
      {resto.length > 0 && (
        // No modal: ver `ActionMenu` (radix-ui/primitives#3317).
        <DropdownMenu.Root modal={false}>
          <DropdownMenu.Trigger>
            <button
              type="button"
              aria-label={`Ver los ${pedidos.length} pedidos`}
              title="Ver todos los pedidos"
              className="rounded-full bg-sky-50 dark:bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 dark:text-sky-300 hover:bg-sky-100 dark:hover:bg-sky-500/20 cursor-pointer"
            >
              +{resto.length}
            </button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Content
            align="start"
            className="bg-white! dark:bg-zinc-900! min-w-44 rounded-xl shadow-xl border border-slate-100 dark:border-slate-800 z-50 p-1"
          >
            <DropdownMenu.Label className="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Pedidos de esta recepción
            </DropdownMenu.Label>
            {pedidos.map((p, i) => (
              <PedidoMenuItem key={p.id} pedido={p} isPrincipal={i === 0} />
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Root>
      )}
    </span>
  );
};

const OrigenCell = ({ tipo, origen }: { tipo: string; origen: string }) => (
  <span className="flex flex-col items-start gap-1">
    <span className="whitespace-nowrap font-mono text-xs font-semibold text-slate-700 dark:text-slate-200">
      {textOrDash(origen)}
    </span>
    <StatusBadge status={tipo} config={QUALITY_TIPO_ORIGEN_CFG} />
  </span>
);

/** Proveedor arriba y almacén debajo: una sola columna para "de quién / a dónde". */
const ProveedorAlmacen = ({ proveedor, almacen }: { proveedor: string; almacen?: string }) => (
  <span className="flex flex-col">
    <span className="max-w-56 truncate text-slate-700 dark:text-slate-200" title={proveedor || undefined}>
      {proveedor || <span className="text-slate-400">Interno</span>}
    </span>
    {almacen !== undefined && <span className="text-[11px] text-slate-400">{textOrDash(almacen)}</span>}
  </span>
);

const pendingHelper = createColumnHelper<QualityPendingRow>();

export const getQualityPendingColumns = ({ onInspect }: { onInspect: (r: QualityPendingReception) => void }) =>
  [
    // Sin columna de acciones: el folio es la acción (abre la inspección).
    pendingHelper.accessor("folio", {
      header: "Recepción",
      cell: ({ row, getValue }) => (
        <span className="flex flex-col items-start gap-0.5">
          <FolioButton folio={getValue()} title="Inspeccionar" onClick={() => onInspect(row.original.reception)} />
          <span className="text-[11px] tabular-nums text-slate-400">Recibida {formatLocalDate(row.original.fecha_recepcion)}</span>
        </span>
      ),
    }),
    pendingHelper.accessor("pedido", {
      header: "Pedido",
      cell: ({ row }) => <PedidoCell pedidos={row.original.pedidos} />,
    }),
    pendingHelper.accessor("origen", {
      header: "Origen",
      cell: ({ row }) => <OrigenCell tipo={row.original.tipo_origen} origen={row.original.origen} />,
    }),
    pendingHelper.accessor("proveedor_nombre", {
      header: "Proveedor / Almacén",
      cell: ({ row }) => <ProveedorAlmacen proveedor={row.original.proveedor_nombre} almacen={row.original.almacen} />,
    }),
    pendingHelper.accessor("piezas", {
      header: "Piezas",
      meta: { align: "right" },
      cell: ({ row, getValue }) => (
        <span className="tabular-nums">
          <b className="text-slate-800 dark:text-slate-100">{miles(getValue())}</b>
          <span className="block text-[11px] text-slate-400">
            {row.original.renglones} {row.original.renglones === 1 ? "producto" : "productos"}
          </span>
        </span>
      ),
    }),
  ] as ColumnDef<QualityPendingRow>[];

/**
 * Inspección registrada con «Auditoría externa» (EC-1122): se aceptó todo como
 * liberado. Violeta: en esta fila ya están fuchsia y purple (origen), emerald,
 * amber, rose, slate y zinc (resultado) y amber (por devolver).
 */
export const AUDITORIA_EXTERNA_BADGE_CLS =
  "bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300";

export function AuditoriaExternaBadge() {
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium leading-none whitespace-nowrap ${AUDITORIA_EXTERNA_BADGE_CLS}`}
      title="Auditoría externa: se aceptó toda la mercancía como liberada"
    >
      Auditoría externa
    </span>
  );
}

export const QUALITY_ESTADO_CFG: Record<string, StatusBadgeConfigEntry> = {
  aprobada: { cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300", dot: "bg-emerald-500", label: "Aprobada" },
  aprobada_condicion: { cls: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300", dot: "bg-amber-500", label: "Aprobada con condición" },
  rechazada: { cls: "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300", dot: "bg-rose-500", label: "Rechazada" },
  pendiente: { cls: "bg-slate-50 text-slate-700 dark:bg-slate-500/10 dark:text-slate-300", dot: "bg-slate-400", label: "Pendiente" },
  // EC-947: revertida por un admin; lo liberado salió del almacén.
  anulada: { cls: "bg-zinc-100 text-zinc-600 dark:bg-zinc-500/10 dark:text-zinc-400", dot: "bg-zinc-400", label: "Anulada" },
};

// ── Filtros de encabezado de "Inspeccionadas": fijos o de `filtros/`, nunca de
//    las filas (la tabla solo tiene la página actual) ──────────────────────

const RECHAZOS_OPTIONS: ColumnFilterOption[] = [
  ALL_FILTER_OPTION,
  { value: "true", label: "Con rechazos" },
  { value: "false", label: "Sin rechazos" },
];

interface DoneFilterConfig {
  /** Qué se filtra, para el tooltip. */
  label: string;
  /** Opción que no sale de `filtros/` y siempre está disponible. */
  none?: ColumnFilterOption;
  options: (filtros: QualityInspectionsFiltros) => ColumnFilterOption[];
  /** Opción de un valor sin consultar `filtros/`: solo los códigos con etiqueta propia. */
  fixedOption?: (value: string) => ColumnFilterOption;
  /** Con buscador, para los catálogos. */
  searchable?: boolean;
  menuAlign?: "end";
}

const tipoOrigenOption = (tipo: string): ColumnFilterOption => ({
  value: tipo,
  label: QUALITY_TIPO_LABEL[tipo] ?? tipo,
});

const estadoOption = (estado: string): ColumnFilterOption => ({
  value: estado,
  label: QUALITY_ESTADO_CFG[estado]?.label ?? estado,
  dotClassName: QUALITY_ESTADO_CFG[estado]?.dot,
});

const DONE_FILTERS = {
  pedido: {
    label: "pedido",
    none: { value: SIN_PEDIDO, label: "Sin pedido" },
    options: ({ pedidos }) => pedidos.map(({ id, folio }) => ({ value: String(id), label: folio || `#${id}` })),
    searchable: true,
  },
  tipo_origen: {
    label: "tipo de origen",
    options: ({ tipos_origen }) => tipos_origen.map(tipoOrigenOption),
    fixedOption: tipoOrigenOption,
  },
  proveedor: {
    label: "proveedor",
    none: { value: SIN_PROVEEDOR, label: "Interno" },
    options: ({ proveedores }) =>
      proveedores.map(({ id, nombre }) => ({ value: String(id), label: nombre || `#${id}` })),
    searchable: true,
  },
  estado: {
    label: "resultado",
    options: ({ estados }) => estados.map(estadoOption),
    fixedOption: estadoOption,
  },
  inspector: {
    label: "inspector",
    options: ({ inspectores }) => {
      const repetidos = new Set(
        inspectores.map((i) => i.nombre).filter((nombre, index, all) => all.indexOf(nombre) !== index),
      );
      // El número solo distingue a quienes comparten nombre.
      return inspectores.map(({ id, nombre, numero_empleado }) => ({
        value: String(id),
        label: repetidos.has(nombre) ? `${nombre} (${numero_empleado || `#${id}`})` : nombre || `#${id}`,
      }));
    },
    searchable: true,
    menuAlign: "end",
  },
} satisfies Record<string, DoneFilterConfig>;

/**
 * Encabezado con un filtro de `filtros/`. El valor activo se ve siempre, aunque
 * `filtros/` no lo traiga: con su etiqueta fija, la última que se conoció
 * (`QualityFilterMemory`) o, sin ninguna, su `#id`.
 */
function DoneFilterHeader({
  column,
  title,
  filter,
}: {
  column: Column<QualityDoneRow, unknown>;
  title: string;
  filter: keyof typeof DONE_FILTERS;
}) {
  const { data, isLoading, isInitialError } = useQualityInspectionsFiltros();
  const { label, none, options, fixedOption, searchable, menuAlign }: DoneFilterConfig = DONE_FILTERS[filter];
  const { value } = useColumnServerFilter(column);
  const memory = useQualityFilterMemory();
  const { remember } = memory;

  const available = [ALL_FILTER_OPTION, ...(none ? [none] : []), ...(data ? options(data) : [])];
  const known = value === undefined ? undefined : available.find((option) => option.value === value);
  const remembered = memory.options[filter];
  const fallback =
    value === undefined
      ? undefined
      : (fixedOption?.(value) ??
        (remembered?.value === value ? remembered : { value, label: `#${value}` }));

  const knownLabel = known?.label;
  useEffect(() => {
    if (value !== undefined && knownLabel !== undefined) remember(filter, { value, label: knownLabel });
  }, [filter, value, knownLabel, remember]);

  return (
    <FilterHeader
      title={title}
      column={column}
      options={pinActiveFilterOption(available, value, fallback).options}
      label={label}
      searchable={searchable ? { placeholder: `Buscar ${label}…` } : false}
      isLoading={isLoading}
      isError={isInitialError}
      menuAlign={menuAlign}
    />
  );
}

const doneHelper = createColumnHelper<QualityDoneRow>();

/**
 * Columnas de "Inspeccionadas" en MODO SERVIDOR: `meta.serverSort` es el campo
 * de `ordering` y `meta.serverFilter` la clave del filtro
 * (`qualityInspectionsTable`).
 */
export const getQualityDoneColumns = ({ onOpen }: { onOpen: (i: QualityInspection) => void }) =>
  [
    doneHelper.display({
      id: "recepcion_folio",
      header: "Recepción",
      meta: { label: "Recepción", serverSort: "recepcion_folio" },
      cell: ({ row }) => (
        <FolioButton
          folio={row.original.recepcion_folio}
          title="Ver inspección"
          onClick={() => onOpen(row.original.inspection)}
        />
      ),
    }),
    doneHelper.display({
      id: "fecha",
      meta: { label: "Fecha", serverSort: "fecha" },
      header: () => (
        <div className="flex items-center gap-1.5">
          <span>Fecha</span>
          <ColumnHeaderDateRangeFilter
            label="fecha de inspección"
            fromKey="fecha_desde"
            toKey="fecha_hasta"
          />
        </div>
      ),
      cell: ({ row }) => (
        <span className="whitespace-nowrap tabular-nums text-slate-700 dark:text-slate-200">
          {formatLocalDate(row.original.fecha)}
        </span>
      ),
    }),
    doneHelper.display({
      id: "pedido",
      meta: { label: "Pedido", serverSort: "pedido_folio", serverFilter: "pedido" },
      header: ({ column }) => <DoneFilterHeader column={column} title="Pedido" filter="pedido" />,
      cell: ({ row }) => <PedidoCell pedidos={row.original.pedidos} />,
    }),
    doneHelper.display({
      id: "origen",
      // "Orden de Producción" no cabe en el ancho por defecto (150).
      size: 185,
      meta: { label: "Origen", serverSort: "origen_folio", serverFilter: "tipo_origen" },
      header: ({ column }) => <DoneFilterHeader column={column} title="Origen" filter="tipo_origen" />,
      cell: ({ row }) => <OrigenCell tipo={row.original.tipo_origen} origen={row.original.origen} />,
    }),
    doneHelper.display({
      id: "proveedor_nombre",
      meta: { label: "Proveedor", serverSort: "proveedor_nombre", serverFilter: "proveedor" },
      header: ({ column }) => <DoneFilterHeader column={column} title="Proveedor" filter="proveedor" />,
      cell: ({ row }) => <ProveedorAlmacen proveedor={row.original.proveedor_nombre} />,
    }),
    doneHelper.display({
      id: "estado",
      meta: { label: "Resultado", align: "center", serverSort: "estado", serverFilter: "estado" },
      header: ({ column }) => <DoneFilterHeader column={column} title="Resultado" filter="estado" />,
      cell: ({ row }) => (
        <span className="inline-flex flex-col items-center gap-1">
          <StatusBadge status={row.original.estado} config={QUALITY_ESTADO_CFG} />
          {row.original.auditoria_externa && <AuditoriaExternaBadge />}
          {/* EC-951: piezas rechazadas o en cuarentena aún sin devolver al proveedor;
              desde nucleo-erp#1879 también las rechazadas de un renglón liberado o en concesión. */}
          {row.original.inspection.tiene_devolucion_pendiente === true && (
            <span
              className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium leading-none whitespace-nowrap bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400"
              title="Tiene piezas rechazadas o en cuarentena pendientes de devolver al proveedor"
            >
              Por devolver
            </span>
          )}
        </span>
      ),
    }),
    doneHelper.display({
      id: "aprobadas",
      header: "Aprobadas",
      meta: { label: "Aprobadas", align: "right", serverSort: "piezas_aprobadas" },
      cell: ({ row }) => (
        <span className="tabular-nums font-semibold text-emerald-700 dark:text-emerald-300">
          {miles(row.original.aprobadas)}
        </span>
      ),
    }),
    doneHelper.display({
      id: "rechazadas",
      meta: {
        label: "Rechazadas",
        align: "right",
        serverSort: "piezas_rechazadas",
        serverFilter: "con_rechazos",
      },
      header: ({ column }) => (
        <FilterHeader
          title="Rechazadas"
          column={column}
          options={RECHAZOS_OPTIONS}
          label="rechazos"
          menuAlign="end"
        />
      ),
      cell: ({ row }) => (
        <span
          className={`tabular-nums font-semibold ${
            row.original.rechazadas > 0 ? "text-rose-600 dark:text-rose-400" : "text-slate-400"
          }`}
        >
          {miles(row.original.rechazadas)}
        </span>
      ),
    }),
    doneHelper.display({
      id: "inspector",
      meta: { label: "Inspector", serverSort: "inspector_nombre", serverFilter: "inspector" },
      header: ({ column }) => <DoneFilterHeader column={column} title="Inspector" filter="inspector" />,
      cell: ({ row }) => (
        <span className="text-slate-600 dark:text-slate-300">{textOrDash(row.original.inspector)}</span>
      ),
    }),
  ] as ColumnDef<QualityDoneRow, unknown>[];
