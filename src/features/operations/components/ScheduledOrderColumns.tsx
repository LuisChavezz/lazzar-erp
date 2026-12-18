"use client";

import type { Column, ColumnDef } from "@tanstack/react-table";
import { Popover } from "@radix-ui/themes";
import { FilterHeader, type ColumnFilterOption } from "@/src/components/ColumnHeaderFilter";
import { ChevronRightIcon } from "@/src/components/Icons";
import { ALL_FILTER_OPTION } from "@/src/utils/columnFilterOptions";
import { formatShortCalendarDateRange, formatShortDate } from "@/src/utils/formatDate";
import { formatOrderAmountWithCurrencyOrDash } from "@/src/features/orders/utils/orderAmountFormat";
import { formatPiezas } from "@/src/utils/formatWorkOrderProgramado";
import { hasMeaningfulOc } from "@/src/features/orders/utils/pedidoFormat";
import { PedidoFolioLink } from "@/src/features/orders/components/PedidoFolioLink";
import {
  PedidoAmountRangeHeaderFilter,
  PedidoRangeHeaderFilter,
} from "@/src/features/orders/components/PedidoHeaderFilters";
import { SUBTOTAL_RANGE_OPTIONS } from "@/src/features/orders/utils/pedidoListParams";
import {
  getPedidoClasificacionLabel,
  getPedidoEstatusConfig,
} from "@/src/features/orders/constants/pedidoStatus";
import {
  getPedidoProgramacionDestinoLabel,
  PEDIDO_PROGRAMACION_DESTINOS,
} from "@/src/features/orders/constants/pedidoProgramacion";
import { useScheduledOrderFilterOptions } from "../hooks/useScheduledOrdersTable";
import type {
  ScheduledParcialidad,
  ScheduledParcialidadesFilterOptions,
} from "../interfaces/scheduled-parcialidad.interface";
import { CANTIDAD_RANGE_OPTIONS } from "../utils/scheduledParcialidadesParams";
import { ACTIONABLE_TEXT_CLASS } from "@/src/components/folioStyles";

/**
 * Columnas de "Pedidos programados" (Mesa de Control, SOLO LECTURA) en MODO
 * SERVIDOR: UNA FILA POR PARCIALIDAD (`parcialidades/`). Las columnas del
 * pedido (folio, cliente, entrega…) se repiten en cada parcialidad del mismo
 * folio; "Parcialidad", "Destino", "Cantidad" y "Comentarios" son de la fila.
 *
 * `meta.serverSort` es el campo de `ordering` del backend y `meta.serverFilter`
 * la clave del filtro (lista blanca en `scheduledParcialidadesTable`). Las
 * opciones de los filtros son FIJAS o salen de `parcialidades/opciones/`
 * (todo el conjunto visible), nunca de las filas: la tabla solo tiene una
 * página. La búsqueda la resuelve el backend (folio, OC, cliente, destino y
 * comentarios).
 *
 * El folio abre directamente el detalle 360° (`PedidoFolioLink`,
 * `?from=scheduled-orders` para que el "Volver" regrese a esta lista y no a
 * "Pedidos"). El estatus del pedido va junto al folio, sin filtro: el endpoint
 * no filtra por estatus (sirve siempre AUTORIZADA y EN PROCESO).
 */

const getDestinoLabel = (row: ScheduledParcialidad): string =>
  row.destino ? getPedidoProgramacionDestinoLabel(row.destino) : "—";

/** Razón social del pedido o, vacía, su nombre de cliente (nucleo-erp#1763). */
const getClienteLabel = (row: ScheduledParcialidad): string | null =>
  row.cliente_razon_social || row.cliente_nombre;

/** Comentario de la parcialidad, o `null` si está vacío o solo trae espacios. */
const getComentarios = (row: ScheduledParcialidad): string | null =>
  row.comentarios.trim() ? row.comentarios : null;

/**
 * Comentario en una línea truncada; el clic abre el texto completo en un
 * `Popover` de Radix Themes (mismo recurso que `ReflectiveLineConfigPopover`).
 * Sin autor ni fecha: el backend re-sella ambos en todas las entradas en cada
 * guardado, así que no son del comentario.
 */
function ProgramacionComentariosPopover({
  comentarios,
  destinoLabel,
}: {
  comentarios: string;
  destinoLabel: string;
}) {
  return (
    <Popover.Root>
      <Popover.Trigger>
        <button
          type="button"
          aria-label={`Comentario de ${destinoLabel}: ${comentarios}`}
          title={comentarios}
          className={`block max-w-full truncate rounded text-left ${ACTIONABLE_TEXT_CLASS}`}
        >
          {comentarios}
        </button>
      </Popover.Trigger>
      <Popover.Content size="1" width="300px" side="top" align="start">
        <p className="pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          Comentarios · {destinoLabel}
        </p>
        <p className="max-h-60 overflow-y-auto whitespace-pre-wrap break-words text-sm text-slate-700 dark:text-slate-200">
          {comentarios}
        </p>
      </Popover.Content>
    </Popover.Root>
  );
}

const DASH = <span className="text-slate-400 dark:text-slate-600">—</span>;

// ─── Filtros de encabezado ────────────────────────────────────────────────────

const PARCIALIDAD_FILTER_OPTIONS: ColumnFilterOption[] = [
  ALL_FILTER_OPTION,
  { value: "unica", label: "Entrega única" },
  { value: "varias", label: "Varias parcialidades" },
];

const COMENTARIOS_FILTER_OPTIONS: ColumnFilterOption[] = [
  ALL_FILTER_OPTION,
  { value: "con", label: "Con comentario" },
  { value: "sin", label: "Sin comentario" },
];

type ScheduledColumn = Column<ScheduledParcialidad, unknown>;
type ScheduledCatalog = Exclude<keyof ScheduledParcialidadesFilterOptions, "puede_ver_importes">;

const KNOWN_DESTINOS: readonly string[] = PEDIDO_PROGRAMACION_DESTINOS;

/**
 * Opciones de un catálogo de `opciones/`. La clasificación usa la misma
 * etiqueta que la celda. Un destino fuera del catálogo (dato viejo) no se
 * ofrece: el filtro `destino` solo acepta los del catálogo (otro valor
 * responde 400).
 */
const catalogOptions = (
  catalog: ScheduledCatalog,
  data: ScheduledParcialidadesFilterOptions | undefined,
): ColumnFilterOption[] =>
  (data?.[catalog] ?? [])
    .filter((option) => catalog !== "destino" || KNOWN_DESTINOS.includes(String(option.value)))
    .map((option) => ({
      value: String(option.value),
      label:
        catalog === "clasificacion"
          ? getPedidoClasificacionLabel(String(option.value))
          : option.label,
    }));

/**
 * Filtro cuyas opciones salen de `parcialidades/opciones/`. El valor es el que
 * espera el filtro del mismo nombre: el id del cliente o de la moneda, el código, "AAAA-MM" o
 * `"sin_fecha"`.
 */
function ScheduledCatalogHeaderFilter({
  column,
  title,
  catalog,
  label,
  searchPlaceholder,
  menuAlign,
}: {
  column: ScheduledColumn;
  title: string;
  catalog: ScheduledCatalog;
  label: string;
  /** Con él, el menú lleva buscador (catálogos largos: clientes). */
  searchPlaceholder?: string;
  menuAlign?: "start" | "end";
}) {
  const { data, isLoading, isInitialError } = useScheduledOrderFilterOptions();
  return (
    <FilterHeader
      title={title}
      column={column}
      options={[ALL_FILTER_OPTION, ...catalogOptions(catalog, data)]}
      label={label}
      searchable={searchPlaceholder ? { placeholder: searchPlaceholder } : undefined}
      isLoading={isLoading}
      isError={isInitialError}
      menuAlign={menuAlign}
    />
  );
}

export interface ScheduledOrderColumnsOptions {
  /**
   * El usuario ve importes (`puede_ver_importes` de `opciones/`). Sin él el
   * backend quita `subtotal` e ignora su filtro y su orden: la columna no se
   * monta (también mientras no se sabe: falla cerrado).
   */
  showAmounts: boolean;
}

export function getScheduledOrderColumns({
  showAmounts,
}: ScheduledOrderColumnsOptions): ColumnDef<ScheduledParcialidad, unknown>[] {
  const columns: ColumnDef<ScheduledParcialidad, unknown>[] = [
    {
      id: "folio",
      accessorKey: "folio",
      header: "Folio",
      meta: { label: "Folio", serverSort: "folio", compactPadding: true },
      // Folio arriba; debajo, estatus y OC (como el folio de Mesa de Control).
      // En un solo renglón que se partía, la fila saltaba de ~54 a ~80px según
      // el largo de la OC; ahora la OC se recorta (completa en `title`) en vez
      // de bajar a un tercer renglón (EC-1070). El folio con su chevron mide
      // ~124px. Relleno compacto, como en las demás: así cupo Moneda a 1440px
      // sin scroll (EC-1145).
      size: 140,
      cell: ({ row }) => {
        const parcialidad = row.original;
        const estatus = getPedidoEstatusConfig(parcialidad.estatus);
        return (
          <div className="flex flex-col items-start gap-1 min-w-0">
            <PedidoFolioLink
              pedidoId={parcialidad.pedido_id}
              folio={parcialidad.folio}
              from="scheduled-orders"
              className="group inline-flex items-center gap-1 font-mono text-[13px] font-bold"
              plainClassName="text-slate-800 dark:text-white"
            >
              <ChevronRightIcon
                className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 group-hover:text-sky-500 dark:group-hover:text-sky-400 group-hover:translate-x-0.5 transition-all"
                aria-hidden="true"
              />
            </PedidoFolioLink>
            <div className="flex items-center gap-1 min-w-0 max-w-full">
              <span
                className={`inline-flex shrink-0 items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold leading-none whitespace-nowrap ${estatus.className}`}
              >
                {estatus.label}
              </span>
              {hasMeaningfulOc(parcialidad.oc) && (
                <span
                  className="min-w-0 truncate text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/10 text-slate-500 dark:text-slate-400 font-mono"
                  title={`Orden de compra: ${parcialidad.oc}`}
                >
                  OC {parcialidad.oc}
                </span>
              )}
            </div>
          </div>
        );
      },
    },
    {
      id: "parcialidad",
      accessorKey: "indice",
      header: ({ column }) => (
        <FilterHeader
          title="Parcialidad"
          column={column}
          options={PARCIALIDAD_FILTER_OPTIONS}
          label="parcialidades"
        />
      ),
      // Sin orden propio: ordenar por índice mezclaría las "1 de N" de todos
      // los pedidos. Ordenar por Folio ya deja cada pedido junto y en orden.
      meta: {
        align: "center",
        label: "Parcialidad",
        serverFilter: "parcialidades",
        compactPadding: true,
      },
      size: 126,
      cell: ({ row }) => (
        <span className="tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
          {row.original.indice + 1} de {row.original.total_parcialidades}
        </span>
      ),
    },
    {
      id: "destino",
      accessorKey: "destino",
      header: ({ column }) => (
        <ScheduledCatalogHeaderFilter column={column} title="Destino" catalog="destino" label="destino" />
      ),
      meta: {
        label: "Destino",
        serverSort: "destino",
        serverFilter: "destino",
        compactPadding: true,
      },
      // El destino más largo, "Corte de manga" (~96px), más el relleno.
      size: 112,
      cell: ({ row }) => (
        <span className="text-slate-700 dark:text-slate-200 whitespace-nowrap">
          {getDestinoLabel(row.original)}
        </span>
      ),
    },
    {
      id: "cantidad",
      accessorKey: "cantidad",
      header: ({ column }) => (
        <PedidoRangeHeaderFilter
          column={column}
          title="Cantidad"
          label="rango de cantidad"
          options={CANTIDAD_RANGE_OPTIONS}
        />
      ),
      meta: {
        align: "right",
        label: "Cantidad",
        serverSort: "cantidad",
        serverFilter: "rango_cantidad",
        compactPadding: true,
      },
      size: 107,
      cell: ({ row }) => {
        const { cantidad } = row.original;
        return cantidad === null ? (
          DASH
        ) : (
          <span className="tabular-nums font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
            {formatPiezas(cantidad)}
          </span>
        );
      },
    },
    {
      id: "comentarios",
      accessorKey: "comentarios",
      header: ({ column }) => (
        <FilterHeader
          title="Comentarios"
          column={column}
          options={COMENTARIOS_FILTER_OPTIONS}
          label="comentarios"
        />
      ),
      // Relleno compacto: el encabezado con su filtro cabe justo.
      meta: { label: "Comentarios", serverFilter: "comentarios", compactPadding: true },
      // Trunca; el comentario completo, en el popover.
      size: 134,
      cell: ({ row }) => {
        const comentarios = getComentarios(row.original);
        if (!comentarios) return DASH;
        return (
          <ProgramacionComentariosPopover
            comentarios={comentarios}
            destinoLabel={getDestinoLabel(row.original)}
          />
        );
      },
    },
    {
      id: "razon_social",
      accessorKey: "cliente_razon_social",
      header: ({ column }) => (
        <ScheduledCatalogHeaderFilter
          column={column}
          title="Razón social"
          catalog="cliente"
          label="razón social"
          searchPlaceholder="Buscar cliente…"
        />
      ),
      meta: {
        label: "Razón social",
        serverSort: "cliente",
        serverFilter: "cliente",
        compactPadding: true,
      },
      // Trunca con el nombre completo en `title`; cede ancho a Importe.
      size: 102,
      cell: ({ row }) => (
        <span
          className="block text-slate-600 dark:text-slate-300 truncate max-w-55"
          title={getClienteLabel(row.original) || undefined}
        >
          {getClienteLabel(row.original) || "—"}
        </span>
      ),
    },
    {
      id: "entrega",
      accessorKey: "fecha_entrega_min",
      header: ({ column }) => (
        <ScheduledCatalogHeaderFilter
          column={column}
          title="Entrega"
          catalog="mes_entrega"
          label="mes de entrega"
        />
      ),
      meta: {
        label: "Entrega",
        serverSort: "entrega",
        serverFilter: "mes_entrega",
        compactPadding: true,
      },
      // Rango compacto, sin repetir mes ni año: "15 – 29 dic 2026" cabe en un
      // renglón. Uno entre dos meses o dos años ("26 feb – 12 mar 2027", ~125px
      // a 13px) no cabe y se parte tras el guion, con cada fecha entera; la
      // fila no crece: Folio ya ocupa dos renglones (EC-1070, EC-1145).
      size: 120,
      cell: ({ row }) => {
        const { fecha_entrega_min, fecha_entrega_max } = row.original;
        const [desde, hasta] = formatShortCalendarDateRange(
          fecha_entrega_min,
          fecha_entrega_max,
        ).split(" – ");
        return (
          <span className="text-slate-500 dark:text-slate-400">
            <span className="whitespace-nowrap">{desde}</span>
            {hasta && (
              <>
                {" – "}
                <span className="whitespace-nowrap">{hasta}</span>
              </>
            )}
          </span>
        );
      },
    },
    {
      id: "clasificacion",
      accessorKey: "clasificacion",
      header: ({ column }) => (
        <ScheduledCatalogHeaderFilter
          column={column}
          title="Clasificación"
          catalog="clasificacion"
          label="clasificación"
        />
      ),
      // Oculta de inicio para que la tabla quepa a 1440px (EC-1070); se
      // muestra desde el selector de columnas, con su filtro.
      meta: {
        label: "Clasificación",
        serverSort: "clasificacion",
        serverFilter: "clasificacion",
        hiddenByDefault: true,
      },
      // Etiqueta más larga: "X - Solo para facturar" (~136px) + 32 de padding.
      size: 180,
      cell: ({ row }) => (
        <span className="text-slate-600 dark:text-slate-300 whitespace-nowrap">
          {getPedidoClasificacionLabel(row.original.clasificacion)}
        </span>
      ),
    },
    {
      // Dato del PEDIDO, no de la parcialidad: último guardado de la
      // programación completa; se repite en todas sus parcialidades.
      id: "ultima_programacion",
      accessorKey: "ultima_programacion",
      header: ({ column }) => (
        <ScheduledCatalogHeaderFilter
          column={column}
          title="Programación guardada"
          catalog="mes_programacion"
          label="mes de programación"
        />
      ),
      meta: {
        label: "Programación guardada",
        serverSort: "programacion",
        serverFilter: "mes_programacion",
        compactPadding: true,
      },
      // Lo que pide el encabezado ("PROGRAMACIÓN" + su filtro): la fecha
      // ("04 dic 2026") cabe de sobra y el usuario trunca con `title`.
      size: 147,
      cell: ({ row }) => {
        const { ultima_programacion, ultima_programacion_usuario } = row.original;
        if (!ultima_programacion) return DASH;
        return (
          <div className="flex flex-col leading-tight">
            {/* Timestamp real: sin `timeZone: "UTC"` (ver `formatShortDate`). */}
            <span className="text-slate-600 dark:text-slate-300 whitespace-nowrap">
              {formatShortDate(ultima_programacion)}
            </span>
            {ultima_programacion_usuario && (
              <span
                className="text-xs text-slate-400 dark:text-slate-500 truncate max-w-45"
                title={ultima_programacion_usuario}
              >
                {ultima_programacion_usuario}
              </span>
            )}
          </div>
        );
      },
    },
    {
      id: "created_at",
      accessorKey: "created_at",
      header: ({ column }) => (
        <ScheduledCatalogHeaderFilter column={column} title="Fecha" catalog="mes" label="mes" />
      ),
      // Oculta de inicio, como Clasificación (EC-1070).
      meta: { label: "Fecha", serverSort: "created_at", serverFilter: "mes", hiddenByDefault: true },
      cell: ({ row }) => (
        <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap">
          {formatShortDate(row.original.created_at)}
        </span>
      ),
    },
  ];

  if (showAmounts) {
    columns.push({
      // Subtotal sin IVA del PEDIDO completo, no de la parcialidad: se repite
      // en cada parcialidad.
      id: "importe_sin_iva",
      accessorKey: "subtotal",
      header: ({ column }) => (
        <PedidoAmountRangeHeaderFilter
          column={column}
          title="Importe del pedido"
          label="rango de importe"
          options={SUBTOTAL_RANGE_OPTIONS}
          menuAlign="end"
        />
      ),
      meta: {
        align: "right",
        label: "Importe del pedido",
        serverSort: "subtotal",
        serverFilter: "rango_subtotal",
        compactPadding: true,
      },
      // "MXN 1,234,567.89" en un renglón (EC-1145); el encabezado, con su orden
      // y su filtro, en dos.
      size: 132,
      cell: ({ row }) => (
        <span className="whitespace-nowrap tabular-nums font-semibold text-slate-700 dark:text-slate-200">
          {formatOrderAmountWithCurrencyOrDash(row.original.subtotal, row.original.moneda_codigo)}
        </span>
      ),
    });
  }

  columns.push({
    // Aparte del bloque de importes: no es un importe, así que se ve y filtra
    // también sin permiso. Elegir una moneda habilita el rango y el orden por
    // importe (EC-1145). El backend no ordena por ella.
    id: "moneda_codigo",
    accessorKey: "moneda_codigo",
    header: ({ column }) => (
      <ScheduledCatalogHeaderFilter
        column={column}
        title="Moneda"
        catalog="moneda"
        label="moneda"
        menuAlign="end"
      />
    ),
    meta: { label: "Moneda", serverFilter: "moneda", compactPadding: true },
    // Lo justo para el encabezado con su filtro (~81px) más el relleno.
    size: 97,
    cell: ({ row }) => (
      <span className="text-slate-500 dark:text-slate-400">
        {row.original.moneda_codigo || "—"}
      </span>
    ),
  });

  return columns;
}
