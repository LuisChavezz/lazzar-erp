"use client";

import type { ColumnDef, HeaderContext } from "@tanstack/react-table";
import { FilterHeader, type ColumnFilterOption } from "./ColumnHeaderFilter";
import {
  ALL_FILTER_OPTION,
  buildCatalogFilterOptions,
  buildDistinctFilterOptions,
  buildMonthFilterOptions,
  EMPTY_VALUE_FILTER_VALUE,
  matchesMonthFilter,
  matchesRangeFilter,
  type RangeFilterOption,
} from "@/src/utils/columnFilterOptions";

/**
 * Opción para las filas SIN valor (`null`, `undefined` o `""`, que las
 * opciones de `distinct`/`options` omiten): con `emptyOption` ("Sin área",
 * "Sin tipo"…) va SIEMPRE fijada en primer lugar, antes de las opciones del
 * catálogo o de las filas, y filtra exactamente esas filas. Sin ella, las filas
 * vacías no tienen opción, como hasta ahora.
 */
type EmptyOptionSpec = { emptyOption?: string };

/**
 * Cómo se filtra una columna desde su encabezado (estilo Excel). Cada `get`
 * lee el dato CRUDO de la fila (un id, una fecha ISO, un número), no lo que
 * pinta la celda.
 */
export type HeaderFilterSpec<T> = {
  /**
   * Qué se filtra, para el `aria-label`/`title` del embudo, cuando no es la
   * columna misma (p. ej. el folio que filtra por estatus, o el nombre que
   * filtra por `activo`). Sin él, el título de la columna.
   */
  filterLabel?: string;
} & (
  /** Un valor por opción, tomado de las filas (estatus, cliente, operador…). */
  | ({
      type: "distinct";
      get: (row: T) => string | number | null | undefined;
      /** Etiqueta visible de cada valor; por defecto, el valor mismo. */
      label?: (row: T) => string | null | undefined;
      /** Con buscador, para catálogos largos. */
      searchable?: boolean;
    } & EmptyOptionSpec)
  /**
   * Un valor por opción, tomado de un catálogo del front (estatus, prioridad,
   * clasificación): todas las opciones del catálogo en su orden, aunque ninguna
   * fila las tenga, más al final los valores de las filas que el catálogo no
   * cubre. Compara como `distinct`, contra el valor crudo.
   */
  | ({
      type: "options";
      get: (row: T) => string | number | null | undefined;
      /** Opciones del catálogo (`optionsFromConfig`, o un arreglo `{ value, label }[]`). */
      options: ColumnFilterOption[];
      /**
       * Etiqueta de los valores de las filas que el catálogo NO cubre (la de la
       * primera fila con ese valor); sin ella, el valor crudo. No toca las
       * opciones del catálogo.
       */
      label?: (row: T) => string | null | undefined;
    } & EmptyOptionSpec)
  /** Un mes por opción, del más reciente al más antiguo. */
  | { type: "month"; get: (row: T) => string | null | undefined; emptyLabel?: string }
  /** Rangos fijos de cantidad o importe. */
  | { type: "range"; get: (row: T) => number | string | null | undefined; ranges: RangeFilterOption[] }
  /** "Con / sin": hay dato (texto no vacío, número > 0) o no. */
  | { type: "presence"; get: (row: T) => unknown; con: string; sin: string }
  /** Un booleano, con su etiqueta para cada lado. */
  | { type: "boolean"; get: (row: T) => boolean | null | undefined; yes: string; no: string }
);

/**
 * Filtro del EMPLEADO de un registro de RH (vacaciones, ausencias, nóminas…):
 * compara contra el FK crudo `empleado` y rotula cada opción con
 * `empleado_nombre`, que la fila ya trae resuelto (con su respaldo
 * `Empleado #N`, el mismo texto que la celda). Con buscador: la lista de
 * empleados puede ser larga.
 *
 * `isInactive` (opcional, de la página que ya carga el catálogo de empleados;
 * ver `getInactiveEmployeeLookup`) agrega " (inactivo)" a la opción —y a su
 * ficha— de un empleado dado de baja, para distinguirlo de un homónimo
 * activo. Solo cambia la etiqueta: el filtro sigue comparando el id.
 */
export const employeeHeaderFilter = <
  T extends { empleado: number; empleado_nombre: string },
>(
  isInactive?: (empleado: number) => boolean,
): HeaderFilterSpec<T> => ({
  type: "distinct",
  get: (r) => r.empleado,
  label: (r) => (isInactive?.(r.empleado) ? `${r.empleado_nombre} (inactivo)` : r.empleado_nombre),
  searchable: true,
});

/**
 * Filtro del `estado` de negocio de un registro, con ficha "Estatus: …": el
 * catálogo `options` completo, en su orden, y al final cada código de las
 * filas que el catálogo no cubre, crudo (igual que su badge).
 */
export const estadoHeaderFilter = <T extends { estado: string }>(
  options: ColumnFilterOption[],
): HeaderFilterSpec<T> => ({
  type: "options",
  filterLabel: "estatus",
  get: (r) => r.estado,
  options,
});

const hasValue = (value: unknown) =>
  typeof value === "number" ? value > 0 : typeof value === "string" ? value.trim() !== "" : Boolean(value);

/** La opción de `emptyOption`, si el spec la pide: va justo después de "Todos". */
const emptyOptions = (emptyOption: string | undefined): ColumnFilterOption[] =>
  emptyOption ? [{ value: EMPTY_VALUE_FILTER_VALUE, label: emptyOption }] : [];

function buildOptions<T>(spec: HeaderFilterSpec<T>, rows: T[]): ColumnFilterOption[] {
  switch (spec.type) {
    case "distinct":
      return [
        ALL_FILTER_OPTION,
        ...emptyOptions(spec.emptyOption),
        ...buildDistinctFilterOptions(rows, spec.get, spec.label),
      ];
    case "options":
      return [
        ALL_FILTER_OPTION,
        ...emptyOptions(spec.emptyOption),
        ...buildCatalogFilterOptions(rows, spec.get, spec.options, spec.label),
      ];
    case "month":
      return [ALL_FILTER_OPTION, ...buildMonthFilterOptions(rows.map(spec.get), spec.emptyLabel)];
    case "range":
      return [ALL_FILTER_OPTION, ...spec.ranges.map(({ value, label }) => ({ value, label }))];
    case "presence":
      return [ALL_FILTER_OPTION, { value: "con", label: spec.con }, { value: "sin", label: spec.sin }];
    case "boolean":
      return [ALL_FILTER_OPTION, { value: "si", label: spec.yes }, { value: "no", label: spec.no }];
  }
}

function matches<T>(spec: HeaderFilterSpec<T>, row: T, filterValue: string | undefined): boolean {
  if (!filterValue) return true;
  switch (spec.type) {
    case "distinct":
    case "options": {
      const value = spec.get(row);
      if (spec.emptyOption && filterValue === EMPTY_VALUE_FILTER_VALUE) {
        return value === null || value === undefined || value === "";
      }
      return String(value ?? "") === filterValue;
    }
    case "month":
      return matchesMonthFilter(spec.get(row), filterValue);
    case "range":
      return matchesRangeFilter(spec.ranges, spec.get(row), filterValue);
    case "presence":
      return (filterValue === "con") === hasValue(spec.get(row));
    case "boolean":
      return (filterValue === "si") === Boolean(spec.get(row));
  }
}

/**
 * Encabezado de toda columna con filtro de `withHeaderFilters`. Es un
 * componente de MÓDULO, con identidad estable: `flexRender` monta el `header`
 * como componente, así que una función nueva en cada llamada remontaría el
 * filtro (menú abierto, búsqueda tecleada) con cada cambio de filas. Lee
 * título y opciones —ya calculadas con las filas vigentes— de
 * `meta.headerFilter` de la columna, que se renueva en cada llamada.
 */
function HeaderFilterCell<T>({ column }: HeaderContext<T, unknown>) {
  const headerFilter = column.columnDef.meta?.headerFilter;
  if (!headerFilter) return null;
  return <FilterHeader column={column} {...headerFilter} />;
}

/** Id con el que TanStack identificará la columna (`id` o, si no, `accessorKey`). */
const columnKey = <T,>(column: ColumnDef<T, unknown>): string | undefined =>
  column.id ?? (column as { accessorKey?: string }).accessorKey;

/**
 * Agrega un filtro de encabezado a las columnas de una tabla en modo cliente:
 * a cada columna nombrada en `specs` (por su `id` o `accessorKey`) le pone
 * título + embudo (`HeaderFilterCell`, con su configuración en
 * `meta.headerFilter`), su `filterFn` y `meta.label`. Las opciones
 * se construyen con `rows` —la lista completa, que en modo cliente ya está en
 * memoria—. Las columnas que no aparecen en `specs` no cambian.
 *
 * El título es el `header` string de la columna o, si es un componente, su
 * `meta.label`. Una columna alineada a la derecha abre su menú hacia la
 * izquierda para no salirse del marco de la tabla.
 *
 * `rowsError`: las filas de las opciones no se pudieron cargar (p. ej. la lista
 * completa de un listado con filtros de servidor). Los filtros `distinct`, cuyas
 * opciones salen solo de las filas, lo dicen en su menú en vez de verse vacíos.
 */
export function withHeaderFilters<T>(
  columns: ColumnDef<T, unknown>[],
  rows: T[],
  specs: Partial<Record<string, HeaderFilterSpec<T>>>,
  { rowsError = false }: { rowsError?: boolean } = {},
): ColumnDef<T, unknown>[] {
  return columns.map((column) => {
    const key = columnKey(column);
    const spec = key ? specs[key] : undefined;
    if (!spec) return column;
    const title =
      typeof column.header === "string" ? column.header : (column.meta?.label ?? key ?? "");
    const options = buildOptions(spec, rows);
    return {
      ...column,
      meta: {
        ...column.meta,
        label: column.meta?.label ?? title,
        // Nombre del chip "Filtrado por" de `DataTable` (ver `ColumnMeta.filterLabel`).
        ...(spec.filterLabel && {
          filterLabel: spec.filterLabel.charAt(0).toUpperCase() + spec.filterLabel.slice(1),
        }),
        headerFilter: {
          title,
          options,
          label: spec.filterLabel || title.toLowerCase(),
          searchable:
            spec.type === "distinct" && spec.searchable
              ? { placeholder: `Buscar ${title.toLowerCase()}…` }
              : false,
          menuAlign: column.meta?.align === "right" ? "end" : "start",
          isError: rowsError && spec.type === "distinct",
        },
      },
      header: HeaderFilterCell<T>,
      filterFn: (row, _columnId, filterValue) =>
        matches(spec, row.original, filterValue as string | undefined),
    } as ColumnDef<T, unknown>;
  });
}
