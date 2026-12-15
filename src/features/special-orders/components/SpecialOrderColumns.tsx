"use client";

import { type ColumnDef } from "@tanstack/react-table";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { FolioActionMenu } from "@/src/components/FolioActionMenu";
import { ViewIcon } from "@/src/components/Icons";
import { getPedidoClasificacionLabel } from "@/src/features/orders/constants/pedidoStatus";
import { toMexicoDayLocalDate } from "@/src/utils/mexicoTime";
import { StatusBadge, type StatusBadgeConfigEntry } from "@/src/components/StatusBadge";
import type { SpecialOrderListItem } from "../interfaces/special-order.interface";
import { isAtrasadoActivo } from "../utils/specialOrderAlert";
import { ServiciosCell } from "./ServiceOrdersTracking";
import { EntregaCell, OpsCell, PreOrdenCell, SiguientePasoCell, TrabajoCell } from "./SpecialOrderPriorityCells";
import {
  AtrasadoHeaderFilter,
  ClasificacionHeaderFilter,
  ClienteHeaderFilter,
  MesConfirmacionHeaderFilter,
  SiguientePasoHeaderFilter,
} from "./SpecialOrderHeaderFilters";

/**
 * "X de Y tallas" con barra: verde al completar, ámbar si falta alguna, gris
 * si ninguna tiene SKU. Debajo, cuántas ya están en catálogo.
 */
const SkuProgressCell = ({ order }: { order: SpecialOrderListItem }) => {
  const total = order.tallas_total;
  const conSku = order.tallas_con_sku;
  if (total === undefined || conSku === undefined) {
    return <span className="text-sm text-slate-400 dark:text-slate-600">—</span>;
  }
  if (total <= 0) {
    return <span className="text-xs text-slate-400 dark:text-slate-500">Sin tallas</span>;
  }
  const pct = Math.min(100, Math.round((conSku / total) * 100));
  const tone =
    conSku >= total
      ? { text: "text-emerald-600 dark:text-emerald-400", bar: "bg-emerald-500", label: "Completo" }
      : conSku === 0
        ? { text: "text-slate-500 dark:text-slate-400", bar: "bg-slate-400", label: "Sin SKU" }
        : { text: "text-amber-600 dark:text-amber-400", bar: "bg-amber-500", label: "Incompleto" };
  return (
    <div className="flex flex-col gap-1" title={`${conSku} de ${total} tallas con SKU`}>
      <span className="text-xs whitespace-nowrap">
        <span className={`font-semibold ${tone.text}`}>{tone.label}</span>{" "}
        <span className="tabular-nums text-slate-500 dark:text-slate-400">
          {conSku}/{total} tallas
        </span>
      </span>
      <span
        className="h-1 w-24 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden"
        role="progressbar"
        aria-valuenow={pct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Tallas con SKU"
      >
        <span className={`block h-full rounded-full ${tone.bar}`} style={{ width: `${pct}%` }} />
      </span>
      {order.tallas_en_catalogo !== undefined && (
        <span className="text-[11px] tabular-nums text-slate-400 dark:text-slate-500">
          {order.tallas_en_catalogo}/{total} en catálogo
        </span>
      )}
    </div>
  );
};

const ATRASADO_CFG: Record<"atrasado", StatusBadgeConfigEntry> = {
  atrasado: {
    label: "Atrasado · prioridad",
    cls: "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400",
    dot: "bg-red-500",
  },
};

/**
 * Alerta de 24 h: badge rojo y las horas TAL COMO las manda el servidor
 * (`horas_en_produccion`, contadas desde que se creó el pedido); no se
 * recalculan en el navegador.
 */
const AtrasadoBadge = ({ horas }: { horas: number | null | undefined }) => (
  <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
    <StatusBadge status="atrasado" config={ATRASADO_CFG} />
    {horas != null && (
      <span
        className="text-xs font-medium tabular-nums text-red-600 dark:text-red-400 whitespace-nowrap"
        title="Horas desde que se creó el pedido"
      >
        {horas} h
      </span>
    )}
  </span>
);

export interface SpecialOrderColumnCallbacks {
  /** Navega a la página de detalle del pedido especial. */
  onViewDetail: (id: number) => void;
}

/**
 * Columnas del listado de pedidos especiales en MODO SERVIDOR (EC-1047).
 * `meta.serverSort` es el nombre de `ordering` del backend (lista blanca de
 * EC-1063) y `meta.serverFilter` la clave del filtro (`specialOrdersTable`).
 * Servicios y OP no ordenan: el backend no tiene nombre para ellas. Los
 * encabezados con filtro son componentes de módulo (`SpecialOrderHeaderFilters`)
 * que leen la pestaña y los criterios de un contexto, para no remontarse.
 *
 * Todas las columnas se montan SIEMPRE y pintan "—" si la fila no trae el dato:
 * antes las de campos opcionales se montaban solo si alguna fila cargada lo
 * traía, lo que con una página a la vez las haría aparecer y desaparecer al
 * paginar. El backend ya manda esos campos en toda fila.
 */
export const getSpecialOrderColumns = ({
  onViewDetail,
}: SpecialOrderColumnCallbacks): ColumnDef<SpecialOrderListItem>[] => [
  {
    id: "folio",
    accessorFn: (order) => order.folio || `Pedido #${order.id}`,
    // El filtro del folio es la alerta de 24 h (`atrasado`).
    header: AtrasadoHeaderFilter,
    meta: { label: "Folio", serverSort: "folio", serverFilter: "atrasado" },
    // El folio es el menú de acciones de la fila (con ">"): sin columna aparte
    // de "Acciones", igual que el resto de los listados de Producción.
    size: 180,
    // Bajo el folio va la alerta de 24 h, como el estatus en otros listados.
    cell: (info) => (
      <FolioActionMenu
        folio={info.getValue<string>()}
        items={[
          { label: "Ver detalle", icon: ViewIcon, onSelect: () => onViewDetail(info.row.original.id) },
        ]}
        status={
          info.row.original.activo === false ? (
            <span className="inline-flex rounded-full bg-red-50 dark:bg-red-500/10 px-2 py-0.5 text-[11px] font-semibold text-red-700 dark:text-red-300">
              Cancelado
            </span>
          ) : isAtrasadoActivo(info.row.original) ? (
            <AtrasadoBadge horas={info.row.original.horas_en_produccion} />
          ) : undefined
        }
      />
    ),
  },
  {
    id: "cliente_nombre",
    accessorFn: (order) => order.cliente_nombre ?? "",
    header: ClienteHeaderFilter,
    meta: { label: "Cliente", serverSort: "cliente_nombre", serverFilter: "cliente_nombre" },
    cell: ({ row }) => (
      <span className="text-sm text-slate-700 dark:text-slate-200">
        {row.original.cliente_nombre || "—"}
      </span>
    ),
  },
  {
    id: "clasificacion",
    accessorFn: (order) => getPedidoClasificacionLabel(order.clasificacion),
    header: ClasificacionHeaderFilter,
    meta: { label: "Clasificación", serverSort: "clasificacion", serverFilter: "clasificacion" },
    cell: ({ row }) => {
      const sinClasificacion = !row.original.clasificacion;
      return (
        <span
          className={`text-sm whitespace-nowrap ${
            sinClasificacion
              ? "text-slate-400 dark:text-slate-500"
              : "text-slate-700 dark:text-slate-200"
          }`}
        >
          {getPedidoClasificacionLabel(row.original.clasificacion)}
        </span>
      );
    },
  },
  {
    // Qué urge: fecha compromiso y días que faltan. Sin fecha, al final.
    id: "fecha_compromiso",
    accessorFn: (order) => order.fecha_compromiso ?? undefined,
    header: "Entrega",
    meta: { serverSort: "fecha_compromiso" },
    size: 150,
    cell: ({ row }) => <EntregaCell fecha={row.original.fecha_compromiso} />,
  },
  {
    // Tamaño del trabajo y servicios que lleva.
    id: "trabajo",
    accessorFn: (order) => order.piezas_total,
    header: "Trabajo",
    meta: { label: "Trabajo", serverSort: "piezas_total" },
    size: 190,
    cell: ({ row }) => <TrabajoCell order={row.original} />,
  },
  {
    // Ordena por etapa del proceso (la misma regla que la celda).
    id: "siguiente_paso",
    accessorFn: (order) => order.id,
    header: SiguientePasoHeaderFilter,
    meta: { label: "Siguiente paso", serverSort: "siguiente_paso", serverFilter: "siguiente_paso" },
    size: 150,
    cell: ({ row }) => <SiguientePasoCell order={row.original} />,
  },
  {
    // Ordena por etapa de la pre-orden; sin pre-orden, al final.
    id: "pre_orden",
    accessorFn: (order) => order.pre_orden?.estatus_display ?? "",
    header: "Pre-orden",
    meta: { serverSort: "pre_orden" },
    size: 160,
    cell: ({ row }) => <PreOrdenCell order={row.original} />,
  },
  {
    id: "ordenes_servicio",
    accessorFn: (order) =>
      Object.values(order.ordenes_servicio ?? {}).flat().map((o) => o.folio).join(" "),
    header: "Servicios",
    size: 170,
    cell: ({ row }) => <ServiciosCell order={row.original} />,
  },
  {
    id: "ordenes_produccion",
    accessorFn: (order) => (order.ordenes_produccion ?? []).map((op) => op.folio_op).join(" "),
    header: "OP",
    size: 200,
    cell: ({ row }) => <OpsCell order={row.original} />,
  },
  {
    // Avance del alta de SKU (tallas con SKU de producción contra tallas con
    // cantidad). Ordena por porcentaje; sin tallas, al final.
    id: "sku_avance",
    accessorFn: (order) => order.tallas_con_sku,
    header: "SKU",
    meta: { label: "SKU", serverSort: "sku_avance" },
    size: 170,
    cell: ({ row }) => <SkuProgressCell order={row.original} />,
  },
  {
    // Mismo formato que "Fecha confirmada" del listado de pedidos: el día de
    // México del valor (medianoche de México con offset), en cualquier zona.
    // Se filtra por mes (`fecha_confirmacion_mes`).
    id: "fecha_confirmacion",
    accessorFn: (order) => order.fecha_confirmacion ?? "",
    header: MesConfirmacionHeaderFilter,
    meta: { label: "Fecha confirmada", serverSort: "fecha_confirmacion", serverFilter: "fecha_confirmacion_mes" },
    cell: ({ row }) => {
      const parsedDate = toMexicoDayLocalDate(row.original.fecha_confirmacion);
      return (
        <span className="text-sm text-slate-500 dark:text-slate-400 whitespace-nowrap">
          {parsedDate ? format(parsedDate, "d MMM yyyy", { locale: es }) : "—"}
        </span>
      );
    },
  },
];
