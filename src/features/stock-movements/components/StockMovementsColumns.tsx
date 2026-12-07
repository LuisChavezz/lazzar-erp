"use client";

import type { Column, ColumnDef } from "@tanstack/react-table";
import { FilterHeader, type ColumnFilterOption } from "@/src/components/ColumnHeaderFilter";
import { FolioActionMenu } from "@/src/components/FolioActionMenu";
import { ChevronRightIcon, UserIcon, ViewIcon } from "@/src/components/Icons";
import { STOCK_MOVEMENT_REPORT_TYPE_CONFIG } from "@/src/features/stock/constants/stockMovementReportTypes";
import { ALL_FILTER_OPTION } from "@/src/utils/columnFilterOptions";
import { formatShortDate, formatShortTime } from "@/src/utils/formatDate";
import { useStockMovementsFiltros } from "../hooks/useStockMovementsTable";
import {
  STOCK_MOVEMENT_TIPOS,
  type StockMovement,
  type StockMovementTipo,
} from "../interfaces/stock-movements.interface";

/**
 * Callbacks de la tabla. El diálogo de detalle NO vive en la celda (las celdas
 * se desmontan al ordenar, filtrar o paginar): lo monta `StockMovementsView`.
 */
export interface StockMovementsColumnsCallbacks {
  onViewDetail: (movementId: number) => void;
}

type MovementColumn = Column<StockMovement, unknown>;

const tipoConfig = (tipo: string) => STOCK_MOVEMENT_REPORT_TYPE_CONFIG[tipo as StockMovementTipo];

/** Opciones FIJAS del tipo (el enum del backend), nunca de las filas: la tabla solo tiene una página. */
const TIPO_OPTIONS: ColumnFilterOption[] = [
  ALL_FILTER_OPTION,
  ...STOCK_MOVEMENT_TIPOS.map((tipo) => ({
    value: tipo,
    label: STOCK_MOVEMENT_REPORT_TYPE_CONFIG[tipo].label,
    dotClassName: STOCK_MOVEMENT_REPORT_TYPE_CONFIG[tipo].dot,
  })),
];

/** Usuarios con movimientos (`filtros/` sin filtros), con buscador. */
function UsuarioHeader({ column }: { column: MovementColumn }) {
  const { data, isLoading, isInitialError } = useStockMovementsFiltros();
  const options: ColumnFilterOption[] = [
    ALL_FILTER_OPTION,
    ...(data?.usuarios ?? []).map((u) => ({ value: String(u.id), label: u.nombre || `Usuario #${u.id}` })),
  ];
  return (
    <FilterHeader
      title="Usuario"
      column={column}
      options={options}
      label="usuario"
      searchable={{ placeholder: "Buscar usuario…" }}
      isLoading={isLoading}
      isError={isInitialError}
      menuAlign="end"
    />
  );
}

function TipoBadge({ tipo }: { tipo: string }) {
  const cfg = tipoConfig(tipo);
  if (!cfg) {
    return <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">{tipo}</span>;
  }
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-[10px] font-semibold px-2 py-0.5 rounded-full border leading-none ${cfg.badgeClass}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${cfg.dot}`} />
      {cfg.label}
    </span>
  );
}

/** Origen → destino; un solo lado si el movimiento solo tiene uno. */
function AlmacenCell({ row }: { row: StockMovement }) {
  const origen = row.almacen_origen_nombre;
  const destino = row.almacen_destino_nombre;
  if (!origen && !destino) return <span className="text-slate-400">—</span>;
  if (origen && destino && origen !== destino) {
    return (
      <span className="flex min-w-0 items-center gap-1.5 text-xs text-slate-700 dark:text-slate-200">
        <span className="truncate" title={origen}>{origen}</span>
        <ChevronRightIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-label="a" />
        <span className="truncate" title={destino}>{destino}</span>
      </span>
    );
  }
  const nombre = origen ?? destino ?? "";
  return (
    <span className="block truncate text-xs text-slate-700 dark:text-slate-200" title={nombre}>
      {nombre}
    </span>
  );
}

/**
 * Columnas de Movimientos en MODO SERVIDOR: `meta.serverSort` es un campo de
 * `ordering` (lista blanca en `stockMovementsTable`) y `meta.serverFilter` un
 * filtro de la definición. Almacén, sucursal y fechas van en la barra de arriba.
 *
 * La primera columna es el menú de la fila (`FolioActionMenu`): el folio del
 * documento de origen (o el sintético `AJ-`/`DEV-`/`MOV-<id>`) con el tipo
 * debajo, como en Facturación; no hay columnas aparte "Tipo" ni "Acciones".
 */
export const getStockMovementsColumns = ({
  onViewDetail,
}: StockMovementsColumnsCallbacks): ColumnDef<StockMovement>[] => [
  {
    id: "tipo",
    accessorKey: "origen_folio",
    size: 190,
    // Sin `serverSort`: la celda muestra el folio de origen, que el backend no
    // ordena; ordenar por tipo desde aquí no era lo que se ve.
    meta: { label: "Movimiento", serverFilter: "tipo" },
    header: ({ column }) => <FilterHeader title="Movimiento" column={column} options={TIPO_OPTIONS} label="tipo" />,
    cell: ({ row }) => {
      const movement = row.original;
      const folio = movement.origen_folio || `MOV-${movement.id}`;
      return (
        <FolioActionMenu
          folio={folio}
          menuLabel={`Movimiento ${folio}`}
          accent
          items={[{ label: "Ver detalle", icon: ViewIcon, onSelect: () => onViewDetail(movement.id) }]}
          status={<TipoBadge tipo={movement.tipo_movimiento} />}
        />
      );
    },
  },
  {
    id: "fecha_movimiento",
    accessorKey: "fecha_movimiento",
    header: "Fecha",
    size: 130,
    meta: { label: "Fecha", serverSort: "fecha_movimiento" },
    cell: ({ row }) => {
      const raw = row.original.fecha_movimiento;
      return (
        <div className="flex flex-col leading-tight">
          <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">{formatShortDate(raw)}</span>
          <span className="text-[10px] text-slate-400 dark:text-slate-500 font-medium">{formatShortTime(raw)}</span>
        </div>
      );
    },
  },
  {
    id: "almacen_nombre",
    accessorFn: (row) => row.almacen_origen_nombre ?? row.almacen_destino_nombre ?? "",
    header: "Almacén",
    size: 240,
    meta: { label: "Almacén", serverSort: "almacen_nombre" },
    cell: ({ row }) => <AlmacenCell row={row.original} />,
  },
  {
    id: "sucursal_nombre",
    accessorKey: "sucursal_nombre",
    header: "Sucursal",
    size: 160,
    meta: { label: "Sucursal", serverSort: "sucursal_nombre", hideOnMobile: true },
    cell: ({ row }) => (
      <span className="block truncate text-xs text-slate-600 dark:text-slate-300">
        {row.original.sucursal_nombre || "—"}
      </span>
    ),
  },
  {
    id: "usuario",
    accessorKey: "usuario_nombre",
    size: 180,
    meta: { label: "Usuario", serverSort: "usuario_nombre", serverFilter: "usuario" },
    header: ({ column }) => <UsuarioHeader column={column} />,
    cell: ({ row }) => (
      <div className="flex min-w-0 items-center gap-1.5">
        <UserIcon className="w-3 h-3 shrink-0 text-slate-400" />
        <span className="text-xs font-medium text-slate-600 dark:text-slate-300 truncate">
          {row.original.usuario_nombre || "—"}
        </span>
      </div>
    ),
  },
  {
    id: "renglones",
    accessorKey: "renglones",
    header: "Renglones",
    size: 110,
    meta: { label: "Renglones", align: "right", serverSort: "renglones" },
    cell: ({ row }) => (
      <span className="text-sm tabular-nums text-slate-700 dark:text-slate-200">
        {row.original.renglones.toLocaleString("es-MX")}
      </span>
    ),
  },
];
