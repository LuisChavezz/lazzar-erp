"use client";

import toast from "react-hot-toast";
import { createColumnHelper, type Column, type ColumnDef } from "@tanstack/react-table";
import { FilterHeader, type ColumnFilterOption } from "@/src/components/ColumnHeaderFilter";
import { FolioButton } from "@/src/components/FolioButton";
import { CopyIcon } from "@/src/components/Icons";
import { PedidoFolioLink } from "@/src/features/orders/components/PedidoFolioLink";
import { ALL_FILTER_OPTION } from "@/src/utils/columnFilterOptions";
import { formatShortDate } from "@/src/utils/formatDate";
import { MEXICO_TIME_ZONE } from "@/src/utils/mexicoTime";
import { StatusBadge } from "@/src/components/StatusBadge";
import type { ShipmentListItem, ShipmentsFiltros } from "../interfaces/shipping.interface";
import { SHIPMENT_PIEZAS_RANGES, acceptedTransporteOptions } from "../constants/shipmentsTable";
import { SHIPMENT_STATUS_CONFIG } from "../constants/shipmentStatus";
import { useShipmentsFiltros } from "../hooks/useShipmentsTable";
import { isShipmentCancelled } from "../utils/shipmentCancelAction";
import { shipmentDisplayStatus } from "../utils/shipmentDelivery";

/**
 * Guías distintas del envío: las de sus cajas (nucleo-erp#1613), cada una una
 * sola vez aunque varias cajas la compartan, o la guía única de antes.
 */
export const shipmentGuias = (row: Pick<ShipmentListItem, "guia" | "guias">): string[] =>
  row.guias && row.guias.length > 0 ? [...new Set(row.guias.map((g) => g.guia))] : row.guia ? [row.guia] : [];

const columnHelper = createColumnHelper<ShipmentListItem>();

type ShipmentColumn = Column<ShipmentListItem, unknown>;

/**
 * Cómo salió, en una sola etiqueta (para la celda y la exportación): la
 * paquetería, "Local", o "Sin dato" en los despachos anteriores a la captura
 * obligatoria. Es la misma regla con la que el backend filtra, busca y ordena:
 * una guía hecha solo de espacios no cuenta.
 */
export function shipmentTransporteLabel(
  row: Pick<ShipmentListItem, "tipo_envio" | "paqueteria_display" | "guia">,
): string {
  if (row.tipo_envio === "LOCAL") return "Local";
  return row.paqueteria_display || (row.guia?.trim() ? "Paquetería" : "Sin dato");
}

const miles = (n: number) => n.toLocaleString("es-MX", { maximumFractionDigits: 4 });

// ── Opciones FIJAS de los filtros de encabezado (nunca de las filas: la tabla
//    solo tiene la página actual) ───────────────────────────────────────────

const GUIA_OPTIONS: ColumnFilterOption[] = [
  ALL_FILTER_OPTION,
  { value: "true", label: "Con guía" },
  { value: "false", label: "Sin guía" },
];
const PIEZAS_OPTIONS: ColumnFilterOption[] = [
  ALL_FILTER_OPTION,
  ...SHIPMENT_PIEZAS_RANGES.map(({ value, label }) => ({ value, label })),
];

/** Opciones de cada filtro de catálogo, desde `GET /wms/despachos/filtros/`. */
const CATALOGO_OPTIONS = {
  mes: (filtros: ShipmentsFiltros) => filtros.mes,
  // Por id: dos clientes con el mismo nombre son dos opciones.
  clientes: (filtros: ShipmentsFiltros) =>
    filtros.clientes.map((cliente) => ({ value: String(cliente.id), label: cliente.nombre })),
  transportes: (filtros: ShipmentsFiltros) => acceptedTransporteOptions(filtros.transportes),
} satisfies Record<keyof ShipmentsFiltros, (filtros: ShipmentsFiltros) => { value: string; label: string }[]>;

function CatalogoHeader({
  column,
  title,
  catalogo,
  label,
  searchable,
}: {
  column: ShipmentColumn;
  title: string;
  catalogo: keyof typeof CATALOGO_OPTIONS;
  label: string;
  searchable?: boolean;
}) {
  const { data, isLoading, isInitialError } = useShipmentsFiltros();
  return (
    <FilterHeader
      title={title}
      column={column}
      options={[ALL_FILTER_OPTION, ...(data ? CATALOGO_OPTIONS[catalogo](data) : [])]}
      label={label}
      searchable={searchable ? { placeholder: `Buscar ${label}…` } : undefined}
      isLoading={isLoading}
      isError={isInitialError}
    />
  );
}

interface ShipmentColumnsCallbacks {
  onOpenDetail: (shipmentId: number) => void;
}

/**
 * Columnas del listado de envíos en MODO SERVIDOR: `meta.serverSort` es el
 * campo de `ordering` y `meta.serverFilter` la clave del filtro (listas blancas
 * en `shipmentsTable`). Sin columna de acciones: el detalle se abre desde el
 * folio del embarque (botón con "›"), y ahí viven "Entregar" (EC-955) y
 * "Cancelar" (EC-945). El estado del envío (con "Entregado") va bajo el folio,
 * en la primera columna. "Salió" se muestra siempre: que exista no puede
 * depender de las filas de la página.
 */
export const getShipmentColumns = ({ onOpenDetail }: ShipmentColumnsCallbacks) =>
  [
    columnHelper.accessor("packing_folio", {
      header: "Embarque",
      meta: { serverSort: "packing_folio" },
      cell: ({ row }) => (
        <span className="flex flex-col items-start gap-1">
          <FolioButton folio={row.original.packing_folio} onClick={() => onOpenDetail(row.original.id)} />
          {/* "Entregado" sale de `fecha_entrega`: el `estado` sigue ACTIVO (#1361). */}
          {row.original.estado && (
            <StatusBadge status={shipmentDisplayStatus(row.original)} config={SHIPMENT_STATUS_CONFIG} />
          )}
        </span>
      ),
    }),
    columnHelper.accessor("fecha_creacion", {
      meta: { label: "Salió", serverSort: "fecha_creacion", serverFilter: "mes" },
      header: ({ column }) => (
        <CatalogoHeader column={column as ShipmentColumn} title="Salió" catalogo="mes" label="mes" />
      ),
      cell: ({ row }) => (
        <span className="flex flex-col leading-tight">
          <span className="text-sm text-slate-700 dark:text-slate-200 tabular-nums">
            {row.original.fecha_creacion
              ? formatShortDate(row.original.fecha_creacion, { timeZone: MEXICO_TIME_ZONE })
              : "—"}
          </span>
          {row.original.usuario_nombre && (
            <span className="text-[11px] text-slate-500 dark:text-slate-400">{row.original.usuario_nombre}</span>
          )}
        </span>
      ),
    }),
    // Pedido + cliente en una celda: el cliente es el dato que el usuario
    // reconoce; el folio enlaza al pedido 360°.
    columnHelper.display({
      id: "cliente",
      meta: { label: "Pedido / Cliente", serverSort: "cliente", serverFilter: "cliente" },
      header: ({ column }) => (
        <CatalogoHeader column={column} title="Pedido / Cliente" catalogo="clientes" label="cliente" searchable />
      ),
      cell: ({ row }) => (
        <span className="flex min-w-0 flex-col leading-tight">
          <PedidoFolioLink
            pedidoId={row.original.pedido}
            folio={row.original.pedido_folio}
            from="shipping"
            className="font-mono text-xs font-semibold"
          />
          <span className="max-w-60 truncate text-sm text-slate-700 dark:text-slate-200" title={row.original.cliente_nombre}>
            {row.original.cliente_nombre || "—"}
          </span>
        </span>
      ),
    }),
    columnHelper.display({
      id: "transporte",
      meta: { label: "Transporte", serverSort: "transporte", serverFilter: "transporte" },
      header: ({ column }) => (
        <CatalogoHeader column={column} title="Transporte" catalogo="transportes" label="transporte" />
      ),
      cell: ({ row }) => <TransporteCell shipment={row.original} />,
    }),
    columnHelper.accessor("guia", {
      meta: { label: "Guía", serverSort: "guia", serverFilter: "con_guia" },
      header: ({ column }) => <FilterHeader title="Guía" column={column} options={GUIA_OPTIONS} label="guía" />,
      cell: ({ row }) => {
        const guias = shipmentGuias(row.original);
        if (guias.length <= 1) return <GuiaCell guia={guias[0] ?? ""} />;
        return (
          <div className="flex flex-col gap-0.5">
            {guias.map((g) => (
              <GuiaCell key={g} guia={g} />
            ))}
          </div>
        );
      },
    }),
    columnHelper.accessor("piezas", {
      id: "contenido",
      meta: { label: "Contenido", align: "right", serverSort: "contenido", serverFilter: "rango_piezas" },
      header: ({ column }) => (
        <FilterHeader title="Contenido" column={column} options={PIEZAS_OPTIONS} label="contenido" menuAlign="end" />
      ),
      cell: ({ row }) => {
        const { piezas, lineas, cajas } = row.original;
        // Cancelado: su contenido regresó al almacén; se tacha para que no se lea como enviado.
        const cancelled = isShipmentCancelled(row.original);
        return (
          <span
            className={`flex flex-col items-end leading-tight tabular-nums ${cancelled ? "line-through opacity-60" : ""}`}
            title={cancelled ? "Envío cancelado: sus piezas regresaron al almacén" : undefined}
          >
            <span className="text-sm font-bold text-slate-800 dark:text-slate-100">
              {miles(piezas)} <span className="text-[11px] font-normal text-slate-400">pzas</span>
            </span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {lineas} {lineas === 1 ? "línea" : "líneas"}
              {cajas > 0 && ` · ${cajas} ${cajas === 1 ? "caja" : "cajas"}`}
            </span>
          </span>
        );
      },
    }),
  ] as ColumnDef<ShipmentListItem, unknown>[];

const TRANSPORTE_TONE: Record<string, string> = {
  Local: "bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300",
  "Sin dato": "bg-slate-100 text-slate-500 dark:bg-white/5 dark:text-slate-400",
};

function TransporteCell({ shipment }: { shipment: ShipmentListItem }) {
  const label = shipmentTransporteLabel(shipment);
  const tone = TRANSPORTE_TONE[label] ?? "bg-orange-50 text-orange-700 dark:bg-orange-500/10 dark:text-orange-300";
  return (
    <span className="flex flex-col items-start gap-0.5 leading-tight">
      <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${tone}`}>{label}</span>
      {shipment.tipo_envio === "LOCAL" && shipment.chofer_nombre && (
        <span className="max-w-48 truncate text-[11px] text-slate-500 dark:text-slate-400" title={shipment.chofer_nombre}>
          {shipment.chofer_nombre}
        </span>
      )}
    </span>
  );
}

/** Guía en monoespaciada con botón de copiar (se pega en el rastreo de la paquetería). */
function GuiaCell({ guia }: { guia: string }) {
  if (!guia) return <span className="text-sm text-slate-400">—</span>;
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(guia);
      toast.success("Guía copiada");
    } catch {
      toast.error("No se pudo copiar la guía");
    }
  };
  return (
    <span className="group inline-flex items-center gap-1.5">
      <span className="font-mono text-sm font-semibold tracking-wide text-slate-800 dark:text-slate-100">{guia}</span>
      <button
        type="button"
        onClick={() => void copiar()}
        aria-label={`Copiar guía ${guia}`}
        title="Copiar guía"
        className="rounded p-1 text-slate-400 opacity-0 transition hover:bg-slate-100 hover:text-sky-600 group-hover:opacity-100 focus-visible:opacity-100 dark:hover:bg-white/10 cursor-pointer"
      >
        <CopyIcon className="h-3.5 w-3.5" />
      </button>
    </span>
  );
}
