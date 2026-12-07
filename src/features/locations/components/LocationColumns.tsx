"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { FilterHeader, type ColumnFilterOption } from "@/src/components/ColumnHeaderFilter";
import { FolioActionMenu } from "@/src/components/FolioActionMenu";
import { DeleteIcon, EditIcon } from "@/src/components/Icons";
import { StatusBadge } from "@/src/components/StatusBadge";
import type { ActionMenuItem } from "@/src/components/ActionMenu";
import { ALL_FILTER_OPTION } from "@/src/utils/columnFilterOptions";
import { LOCATION_STATUS_CONFIG, LOCATION_TYPE_LABELS } from "../constants/locationStatus";
import {
  LOCATION_STATUSES,
  LOCATION_TYPES,
  type Location,
  type LocationType,
} from "../interfaces/location.interface";

/**
 * Callbacks y permisos de la tabla. La edición y la confirmación de baja viven
 * en `LocationList`, nunca en la celda (las celdas se desmontan al ordenar,
 * filtrar o paginar).
 */
export interface LocationColumnsOptions {
  onEdit: (location: Location) => void;
  onDelete: (location: Location) => void;
  canEdit: boolean;
  canDelete: boolean;
}

/** Opciones FIJAS (los enums del backend), nunca de las filas: la tabla solo tiene una página. */
const STATUS_OPTIONS: ColumnFilterOption[] = [
  ALL_FILTER_OPTION,
  ...LOCATION_STATUSES.map((estatus) => ({
    value: estatus,
    label: LOCATION_STATUS_CONFIG[estatus].label ?? estatus,
    dotClassName: LOCATION_STATUS_CONFIG[estatus].dot,
  })),
];
const TYPE_OPTIONS: ColumnFilterOption[] = [
  ALL_FILTER_OPTION,
  ...LOCATION_TYPES.map((tipo) => ({ value: tipo, label: LOCATION_TYPE_LABELS[tipo] })),
];

/** "Pasillo-Rack-Nivel-Posición", sin las partes vacías. */
export const locationCoordinates = (location: Pick<Location, "pasillo" | "rack" | "nivel" | "posicion">) =>
  [location.pasillo, location.rack, location.nivel, location.posicion].filter((part) => part?.trim()).join("-");

const coordCell = (value: string) => (
  <span className="text-sm text-slate-600 dark:text-slate-300">{value?.trim() || "—"}</span>
);

/**
 * Columnas de Ubicaciones en MODO SERVIDOR: `meta.serverSort` es un campo de
 * `ordering` (lista blanca en `locationsTable`) y `meta.serverFilter` un filtro
 * de la definición. El almacén se filtra en la barra de arriba.
 *
 * La primera columna es el menú de la fila (`FolioActionMenu`, modo nombre):
 * las coordenadas con el estatus debajo, como en Facturación; no hay columnas
 * aparte "Estado" ni "Acciones". Sin permiso de editar ni de dar de baja, el
 * nombre queda como texto.
 */
export const getLocationColumns = ({
  onEdit,
  onDelete,
  canEdit,
  canDelete,
}: LocationColumnsOptions): ColumnDef<Location>[] => [
  {
    id: "estatus",
    accessorFn: (row) => locationCoordinates(row),
    size: 200,
    // Sin `serverSort`: ordenar por pasillo ya lo hace la columna "Pasillo".
    meta: { label: "Ubicación", serverFilter: "estatus" },
    header: ({ column }) => (
      <FilterHeader title="Ubicación" column={column} options={STATUS_OPTIONS} label="estatus" />
    ),
    cell: ({ row }) => {
      const location = row.original;
      const items: ActionMenuItem[] = [
        { label: "Editar", icon: EditIcon, onSelect: () => onEdit(location), visible: canEdit },
        { label: "Eliminar", icon: DeleteIcon, onSelect: () => onDelete(location), visible: canDelete },
      ];
      return (
        <FolioActionMenu
          name={locationCoordinates(location) || `Ubicación #${location.id_ubicacion}`}
          items={items}
          accent={canEdit || canDelete}
          status={<StatusBadge status={location.estatus} config={LOCATION_STATUS_CONFIG} />}
        />
      );
    },
  },
  {
    id: "almacen_nombre",
    accessorKey: "almacen_nombre",
    header: "Almacén",
    size: 220,
    meta: { label: "Almacén", serverSort: "almacen_nombre" },
    cell: ({ row }) => (
      <span className="block truncate text-sm text-slate-700 dark:text-slate-200">
        {row.original.almacen_nombre || `Almacén #${row.original.almacen}`}
      </span>
    ),
  },
  {
    id: "tipo_ubicacion",
    accessorKey: "tipo_ubicacion",
    size: 150,
    meta: { label: "Tipo", serverSort: "tipo_ubicacion", serverFilter: "tipo_ubicacion" },
    header: ({ column }) => <FilterHeader title="Tipo" column={column} options={TYPE_OPTIONS} label="tipo" />,
    cell: ({ row }) => (
      <span className="text-sm text-slate-600 dark:text-slate-300">
        {LOCATION_TYPE_LABELS[row.original.tipo_ubicacion as LocationType] ?? row.original.tipo_ubicacion}
      </span>
    ),
  },
  {
    id: "pasillo",
    accessorKey: "pasillo",
    header: "Pasillo",
    size: 100,
    meta: { label: "Pasillo", serverSort: "pasillo", hideOnMobile: true },
    cell: ({ row }) => coordCell(row.original.pasillo),
  },
  {
    id: "rack",
    accessorKey: "rack",
    header: "Rack",
    size: 100,
    meta: { label: "Rack", serverSort: "rack", hideOnMobile: true },
    cell: ({ row }) => coordCell(row.original.rack),
  },
  {
    id: "nivel",
    accessorKey: "nivel",
    header: "Nivel",
    size: 100,
    meta: { label: "Nivel", serverSort: "nivel", hideOnMobile: true },
    cell: ({ row }) => coordCell(row.original.nivel),
  },
  {
    id: "posicion",
    accessorKey: "posicion",
    header: "Posición",
    size: 100,
    meta: { label: "Posición", serverSort: "posicion", hideOnMobile: true },
    cell: ({ row }) => coordCell(row.original.posicion),
  },
];
