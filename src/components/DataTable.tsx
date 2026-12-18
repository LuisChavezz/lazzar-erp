"use client";

import {
  useState,
  useRef,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useCallback,
  type Ref,
} from "react";
import {
  ColumnDef,
  flexRender,
  getCoreRowModel,
  useReactTable,
  getSortedRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  SortingState,
  VisibilityState,
  ColumnOrderState,
  ColumnFiltersState,
  PaginationState,
} from "@tanstack/react-table";
import {
  ColumnsSettingsIcon,
  SearchIcon,
  CloseIcon,
  CheckCircleIcon,
  ChevronUpIcon,
  ChevronDownIcon,
  ArrowLeftIcon,
  ChevronRightIcon,
  SyncIcon,
  FilterIcon,
} from "./Icons";
import { Button } from "./Button";
import { Loader } from "./Loader";
import { LoadingSkeleton } from "./LoadingSkeleton";
import { ErrorState } from "./ErrorState";
import { ErrorDisplay } from "./ui/ErrorDisplay";
import { DropdownMenu } from "@radix-ui/themes";
import { menuItemClassName } from "./menuItemStyles";
import {
  DataTableModeContext,
  SERVER_PAGINATION_TABLE_MODE,
  type DataTableModeContextValue,
  type DataTableServerFilters,
} from "./DataTableModeContext";
import type { ColumnFilterOption } from "@/src/utils/columnFilterOptions";
import { rowSearchTextTableOptions } from "@/src/utils/rowSearchText";

export type DataTableVisibleColumn<TData> = {
  id: string;
  header: string;
  accessorKey?: string;
  accessorFn?: (originalRow: TData, index: number) => unknown;
};

/** Lo que expone `DataTable` por `ref`; ver la doc de la prop `ref`. */
export interface DataTableHandle<TData> {
  getFilteredRows: () => TData[];
}

/**
 * Lo que expone `DataTable` por `ref` en MODO SERVIDOR. No tiene
 * `getFilteredRows` a propósito: la tabla solo conoce la página actual, así que
 * "todas las filas que pasan los filtros" no existe en el cliente. Una
 * exportación debe pedir su propio conjunto al backend con los mismos
 * criterios (`criteria` de `useServerTable`). Pasar a una tabla en modo
 * servidor un `ref` tipado con `DataTableHandle` no compila.
 */
export interface DataTableServerHandle<TData> {
  /** Las filas de la página que se está mostrando. */
  getPageRows: () => TData[];
}

/** Opciones del selector "Filas" (cliente y servidor). */
const PAGE_SIZE_OPTIONS: readonly number[] = [10, 20, 50, 100];

/**
 * Modo servidor de `DataTable` (prop `server`): el backend pagina y la tabla
 * solo PINTA el estado que recibe y avisa de lo que el usuario pide. No guarda
 * nada de esto: el dueño es el llamador (normalmente `useServerTable`, que lo
 * sincroniza con la URL).
 */
export interface DataTableServerMode {
  pagination: {
    /** Página actual, 1-indexada. */
    page: number;
    pageSize: number;
    /**
     * Total de registros de la consulta (no de la página). `undefined` mientras
     * no haya respuesta: el pie muestra 0 y una sola página.
     */
    total: number | undefined;
    onPageChange: (page: number) => void;
    onPageSizeChange: (pageSize: number) => void;
    /** Opciones del selector "Filas". Por defecto 10/20/50/100. */
    pageSizeOptions?: readonly number[];
  };
  /**
   * Orden resuelto por el backend. Si se omite, ninguna columna es ordenable
   * (ordenar en memoria solo reacomodaría la página actual).
   *
   * Una columna ordena si declara `meta.serverSort` con un campo de `fields`.
   * La tabla no decide el siguiente orden: avisa con `onToggle` y pinta la
   * flecha que corresponda a `value`.
   */
  sorting?: {
    /** Orden EFECTIVO, en formato `ordering`: `"campo"` (asc) o `"-campo"` (desc). */
    value: string;
    /** Lista blanca de campos por los que el endpoint acepta ordenar. */
    fields: readonly string[];
    /**
     * Motivo por el que AHORA no se ordena por un campo que no está en
     * `fields` (campo → texto). El encabezado de la columna que ordena por él
     * se atenúa y lo explica (tooltip y descripción accesible) en vez de
     * quedar como una columna sin orden. Omitido, nada cambia.
     */
    disabledReasons?: Readonly<Record<string, string>>;
    /** El usuario pulsó el encabezado de la columna que ordena por `field`. */
    onToggle: (field: string) => void;
  };
  /**
   * Búsqueda resuelta por el backend, en el buscador fijo de la barra. Si se
   * omite no hay buscador (buscar en memoria solo vería la página actual).
   *
   * `value` es lo que el usuario lleva tecleado, al instante; la tabla NO
   * aplica debounce: avisa en cada tecla y es el llamador quien decide cuándo
   * consultar. `commit: "now"` (Enter o el botón de limpiar) pide hacerlo ya.
   */
  search?: {
    value: string;
    /**
     * La búsqueda ya consultada (la que produjo las filas en pantalla). La usa
     * el mensaje de "sin resultados"; si se omite, se toma `value`.
     */
    committedValue?: string;
    onChange: (value: string, commit?: "debounced" | "now") => void;
  };
  /**
   * Filtros de encabezado resueltos por el backend. Los lee `ColumnHeaderFilter`
   * (por contexto) en las columnas que declaran `meta.serverFilter`; el estado
   * de filtros de columna de TanStack no participa (`manualFiltering`). Las
   * opciones de cada filtro salen de un catálogo, nunca de las filas cargadas:
   * la tabla solo tiene una página.
   */
  filters?: DataTableServerFilters;
  /**
   * La consulta lleva filtros o búsqueda. Distingue "no hay datos" de "no hay
   * coincidencias" en el estado vacío y decide si se ofrece "Limpiar filtros".
   */
  hasActiveCriteria: boolean;
  /** Quita filtros y búsqueda y vuelve a la página 1. */
  onClearCriteria: () => void;
  /**
   * Hay una consulta con otros parámetros en curso y `data` sigue siendo la
   * página anterior. Atenúa las filas (`aria-busy`) y bloquea el paginador
   * hasta que llegue la respuesta; el encabezado y sus filtros siguen usables.
   */
  isTransitioning?: boolean;
  /**
   * La consulta aún no se ha hecho (está deshabilitada, p. ej. falta un filtro
   * obligatorio). Con este mensaje el cuerpo vacío no afirma "no hay
   * elementos": lo muestra tal cual, sin acciones.
   */
  idleMessage?: string;
}

// ─── Alineación por columna ──────────────────────────────────────────────────
// Declarada por la columna en `meta.align` (tipado en
// `src/types/tanstack-table.d.ts`) y aplicada aquí: en el encabezado, al
// wrapper flex que agrupa etiqueta y flecha de orden dentro del `<th>`, con
// `justify-*` (un `text-*` en el contenido de la columna NO tiene efecto —
// por eso se resuelve aquí y no por columna); en la celda, al `<td>` con
// `text-*`. El default es `"left"` (no añade ninguna clase: el
// comportamiento natural de una celda de tabla); `"center"` y `"right"` son
// opt-in por columna. Regla del proyecto: importes y cantidades numéricas van
// a la DERECHA (`meta: { align: "right" }`) para que los dígitos alineen;
// "Acciones", indicadores de estatus y columnas centradas a propósito,
// `meta: { align: "center" }`; el resto queda a la izquierda.

type DataTableColumnAlign = NonNullable<
  NonNullable<ColumnDef<unknown, unknown>["meta"]>["align"]
>;

const HEADER_ALIGN_CLS: Record<DataTableColumnAlign, string> = {
  left: "",
  center: "justify-center text-center",
  // `flex-row-reverse` + `justify-start`: el grupo se empaqueta a la
  // derecha con la ETIQUETA pegada al borde y la flecha de orden a su
  // izquierda — así la etiqueta queda alineada con los dígitos de la celda
  // esté o no ordenada la columna (con `justify-end` la flecha, al aparecer,
  // la empujaba a la izquierda).
  right: "flex-row-reverse justify-start text-right",
};

const CELL_ALIGN_CLS: Record<DataTableColumnAlign, string> = {
  left: "",
  center: "text-center",
  right: "text-right",
};

type DataTableDensity = NonNullable<DataTableOwnProps<unknown, unknown>["density"]>;

/**
 * Altura mínima de fila en modo panel, por densidad; ver `rowMinHeightCls` en
 * el componente. `"comfortable"` no la fija: su relleno ya la supera.
 */
const PANEL_ROW_MIN_HEIGHT_CLS: Record<DataTableDensity, string> = {
  compact: "h-10",
  standard: "h-12",
  comfortable: "",
};

/** Relleno de celda por densidad; con `meta.compactPadding`, el horizontal baja a 8px. */
const CELL_PADDING_CLS: Record<DataTableDensity, { normal: string; compact: string }> = {
  compact: { normal: "px-4 py-1.5", compact: "px-2 py-1.5" },
  standard: { normal: "px-4 py-2.5", compact: "px-2 py-2.5" },
  comfortable: { normal: "px-6 py-4", compact: "px-2 py-4" },
};

/**
 * Relleno de encabezado por densidad: `"compact"` comparte el de
 * `"standard"`, porque la densidad compacta solo acerca las filas.
 */
const HEADER_PADDING_CLS: Record<DataTableDensity, { normal: string; compact: string }> = {
  compact: CELL_PADDING_CLS.standard,
  standard: CELL_PADDING_CLS.standard,
  comfortable: CELL_PADDING_CLS.comfortable,
};

// ─── Filter types ────────────────────────────────────────────────────────────

export interface DataTableFilterOption {
  value: string;
  label: string;
}

export interface DataTableFilterConfig {
  id: string;
  label: string;
  options: DataTableFilterOption[];
}

export interface DataTableActiveFilter {
  configId: string;
  value: string;
}

interface DataTableOwnProps<TData, TValue> {
  columns: ColumnDef<TData, TValue>[];
  data: TData[];
  baseDataCount?: number;
  searchPlaceholder?: string;
  /**
   * Por defecto (`true`, diseño aprobado) la búsqueda es un input fijo en el
   * extremo izquierdo de la barra. En `false` arranca colapsada detrás del
   * ícono de lupa, junto a los demás íconos — vía de escape, ningún consumidor
   * la usa hoy. En modo servidor (`serverPagination`) no se renderiza ninguna
   * de las dos: filtraría solo la página actual.
   */
  searchAlwaysExpanded?: boolean;
  actionButton?: React.ReactNode;
  /**
   * Opcional, solo en modo cliente: el texto en que busca el buscador para
   * cada fila (contiene, sin distinguir mayúsculas). Sustituye a la búsqueda
   * por columnas, así que debe incluir TODO lo que la lista quiera hacer
   * buscable, también campos que ninguna columna muestra (p. ej. el contacto
   * del cliente en Mesa de Control). Une los campos con `joinRowSearchText`
   * (`src/utils/rowSearchText.ts`). Sin esta prop la búsqueda es exactamente
   * la de siempre: el valor de cada columna.
   */
  getRowSearchText?: (row: TData) => string;
  filterConfig?: DataTableFilterConfig[];
  onActiveFiltersChange?: (filters: DataTableActiveFilter[]) => void;
  onRefetch?: () => void | Promise<unknown>;
  isRefetching?: boolean;
  /**
   * Handle imperativo (`ref` de React 19) con `getFilteredRows()`: las filas
   * que el usuario "está viendo" a lo largo de TODAS las páginas — las que
   * pasan la búsqueda y los filtros (chips y de columna), en el orden actual,
   * SIN recortar por paginación — leídas EN EL MOMENTO de la llamada. Lo
   * consumen las exportaciones (CSV/PDF de Cotizaciones y Clientes) al hacer
   * clic. Es un getter y no un callback `onXxxChange` a propósito: un callback
   * necesita detectar "cambió el conjunto" y cualquier firma (ids, índices,
   * referencias) deja pasar refetches que solo cambian VALORES o que
   * reordenan filas con ids de índice, y el archivo salía con datos viejos;
   * un getter no tiene nada que detectar ni riesgo de bucle de render.
   */
  ref?: Ref<DataTableHandle<TData>>;
  onVisibleColumnsChange?: (columns: DataTableVisibleColumn<TData>[]) => void;
  isLoadingOverlay?: boolean;
  loadingTitle?: string;
  loadingMessage?: string;
  /** Al cambiar, reinicia la paginación a la página 1 sin afectar sorting, búsqueda, filtros o columnas. */
  paginationResetKey?: string | number;
  /**
   * Tamaño de página inicial en modo cliente. Por defecto `20` (diseño
   * aprobado; una de las opciones del selector "Filas") — pásala solo cuando
   * ese consumidor deba arrancar en otro tamaño (el selector sigue
   * permitiendo cambiarlo). En modo servidor no aplica: el `page_size` lo
   * fija el backend.
   */
  defaultPageSize?: number;
  /**
   * Densidad visual de las filas (el encabezado no cambia: `px-4 py-2.5` en
   * `"compact"` y `"standard"`). `"compact"` (por defecto, EC-1070): celdas
   * `px-4 py-1.5`, texto de 13px y, en modo panel, filas de al menos 40px.
   * `"standard"` es la densidad anterior (`py-2.5`, filas de al menos 48px):
   * la usan las tablas que ya son densas por su contenido (celdas de tres
   * renglones, textos de 10-11px), donde la compacta las apretaría.
   * `"comfortable"` conserva el padding/fuente del diseño anterior a ambas
   * (`px-6 py-4`, `text-sm`) — vía de escape, ningún consumidor la usa hoy.
   */
  density?: "comfortable" | "standard" | "compact";
  /**
   * Por defecto (`true`, diseño aprobado) la barra de herramientas, la tabla
   * y el paginador comparten un único marco (borde/esquinas/sombra) con
   * divisores entre secciones. En `false` se renderizan como bloques
   * separados que flotan con su propio margen — vía de escape, ningún
   * consumidor la usa hoy.
   *
   * Es también el INTERRUPTOR del "modo panel": además del marco, fija
   * una altura mínima de fila según `density` (ver `PANEL_ROW_MIN_HEIGHT_CLS`). Nació como
   * opt-in de 6 consumidores y se volvió el default de los 69 en un solo
   * cambio (este), junto con `searchAlwaysExpanded` y `density`.
   */
  framed?: boolean;
  /** Mensaje del estado vacío dentro del cuerpo de la tabla (cuando no hay datos). */
  emptyMessage?: string;
  /**
   * EN MODO SERVIDOR (`server`) carga y error se pintan DENTRO del cuerpo de
   * la tabla, con el encabezado y sus filtros montados: si la consulta con un
   * filtro nuevo falla, el usuario debe poder quitar ese filtro. El error
   * ofrece "Reintentar" (`onErrorRetry`) y, con criterios activos o fuera de
   * la página 1, "Limpiar filtros". Lo que sigue describe el modo cliente.
   *
   * Estado de la consulta del llamador. El TOOLBAR (búsqueda/filtro/refrescar/
   * columnas + `actionButton`) siempre se renderiza como parte del armazón de la
   * tabla; solo el ÁREA DE DATOS alterna entre carga (`isLoading`), error
   * (`isError`), vacío y filas. Así el consumidor puede montar `DataTable` de
   * forma incondicional —en vez de sustituirla por un skeleton/ErrorState en su
   * propio ternario— y su `actionButton` (p. ej. "Nuevo traspaso"/"Registrar
   * CxC") permanece visible y funcional durante la carga y el error. Ambos son
   * opcionales y por defecto `false`, de modo que los consumidores que no los
   * pasan conservan EXACTAMENTE el comportamiento previo (cuerpo = tabla).
   * `isError` tiene prioridad sobre `isLoading`. El llamador decide qué es un
   * error "de pantalla completa" (p. ej. `isError && !hasLoaded`, para conservar
   * la tabla ante un refetch fallido con datos en caché).
   */
  isLoading?: boolean;
  isError?: boolean;
  /** Título del `ErrorState` que se muestra en el cuerpo cuando `isError`. */
  errorTitle?: string;
  /** Mensaje del `ErrorState` que se muestra en el cuerpo cuando `isError`. */
  errorMessage?: string;
  /** `aria-label` del contenedor de carga (skeleton) cuando `isLoading`. */
  loadingAriaLabel?: string;
  /**
   * Handler opcional de reintento. Cuando se pasa, el estado de error del
   * cuerpo (cuando `isError`) usa `ErrorDisplay` y muestra un botón
   * "Reintentar" que lo invoca. Si se omite, el estado de error usa
   * `ErrorState` (sin botón), EXACTAMENTE como antes.
   */
  onErrorRetry?: () => void;
  /**
   * Identidad estable de fila para React/TanStack. Por defecto (omitido) la
   * tabla usa el índice posicional, lo que ata el estado de React a la POSICIÓN
   * y no al dato: si la lista se reordena/refetchea, una celda con estado local
   * (p.ej. un diálogo de detalle abierto por fila) puede quedar apuntando a
   * otra fila. Pásalo (p.ej. `(row) => String(row.id)`) cuando las filas tengan
   * un id propio y su estado deba seguir al dato, no a la posición.
   */
  getRowId?: (originalRow: TData, index: number) => string;
  /**
   * @deprecated Usa el modo servidor (prop `server`, con `useServerTable`),
   * que además de paginar resuelve en el backend la búsqueda, el orden y los
   * filtros, y muestra el total. Esta prop se conserva sin cambios para sus
   * consumidores actuales y no puede combinarse con `server`.
   *
   * Paginación controlada por el servidor. Cuando se proporciona, la tabla NO
   * recorta `data` (el llamador ya pasó solo la página actual, p. ej.
   * `response.results`) y su pager se cablea a `onPageChange` en vez de a la
   * paginación interna en cliente. Si se omite (todos los consumidores
   * actuales), el comportamiento es idéntico al previo: paginación 100 % en
   * cliente sobre `data`.
   */
  serverPagination?: {
    /** Total de páginas, derivado de `count`/`page_size`. */
    pageCount: number;
    /** Página actual, 1-indexada (misma convención que la API). */
    currentPage: number;
    onPageChange: (page: number) => void;
    /** Deshabilita los controles del pager durante la transición de página. */
    isFetching?: boolean;
  };
  /**
   * Opcional, solo en modo cliente: las filas son de una consulta anterior
   * (p. ej. las del filtro de antes mientras carga el nuevo). Las atenúa
   * (`aria-busy`) y las deja `inert`: no reciben clics ni teclado. La barra, el
   * encabezado y el paginador siguen usables. NO cubre lo que una fila ya abrió
   * en un portal (su menú): eso lo frena quien ejecuta la acción. Sin la prop,
   * las filas son las de siempre.
   */
  rowsInert?: boolean;
  /**
   * Por defecto (`false`) el área de filas tiene una altura fija (`h-120`,
   * igual que siempre). En `true` la tabla se estira para llenar la altura de
   * SU CONTENEDOR (`h-full` en vez de `h-120`) y el resto de secciones
   * (toolbar, chips de filtro, paginador) se vuelven `shrink-0` — para cuando
   * el consumidor ya envolvió `DataTable` en un contenedor de altura acotada
   * (p. ej. `h-[calc(100dvh-Xpx)]`) y quiere que SOLO el cuerpo de la tabla
   * absorba el espacio restante, en vez de que la página crezca con el total
   * de filas. Requiere que el padre inmediato pueda darle una altura
   * definida (flex/grid con `min-h-0`, o una altura explícita).
   */
  fillHeight?: boolean;
  /**
   * Solo con `fillHeight`, opcional: clases del área de filas que SUSTITUYEN a
   * `flex-1 min-h-0` mientras la tabla conserva su altura (las mismas
   * condiciones en las que, sin `fillHeight`, el área mide `h-120`). Sin datos
   * base vuelve a `flex-1 min-h-0` y colapsa igual que sin `fillHeight`. Es
   * para un contenedor que solo A VECES acota la altura (según una media o
   * container query): fuera de ese caso el área necesita una altura propia,
   * que no dependa de la del toolbar —p. ej.
   * `"h-120 shrink-0 mi-variante:h-auto mi-variante:flex-1 mi-variante:min-h-0"`—.
   * Sin esta prop, `fillHeight` se comporta exactamente como siempre.
   */
  fillHeightBodyClassName?: string;
}

/**
 * Props que solo tienen sentido con los datos completos en el cliente (o con
 * la `serverPagination` obsoleta). En modo servidor no se aceptan: el tipo las
 * rechaza en vez de ignorarlas en silencio.
 */
type DataTableClientOnlyKeys =
  | "serverPagination"
  | "getRowSearchText"
  | "filterConfig"
  | "onActiveFiltersChange"
  | "paginationResetKey"
  | "defaultPageSize"
  | "baseDataCount"
  | "rowsInert"
  | "searchAlwaysExpanded"
  | "ref";

/** Modo cliente (y `serverPagination`): exactamente las props de siempre. */
type DataTableClientProps<TData, TValue> = DataTableOwnProps<TData, TValue> & {
  server?: undefined;
};

/** Modo servidor: `server` obligatorio y su propio handle de `ref`. */
type DataTableServerProps<TData, TValue> = Omit<
  DataTableOwnProps<TData, TValue>,
  DataTableClientOnlyKeys
> & { [K in Exclude<DataTableClientOnlyKeys, "ref">]?: never } & {
  /**
   * Activa el modo servidor. Si se omite, la tabla se comporta exactamente
   * como siempre (todo en memoria).
   */
  server: DataTableServerMode;
  /** Ver `DataTableServerHandle`. */
  ref?: Ref<DataTableServerHandle<TData>>;
};

type DataTableProps<TData, TValue> =
  | DataTableClientProps<TData, TValue>
  | DataTableServerProps<TData, TValue>;

/**
 * Visibilidad inicial: `false` para cada columna con `meta.hiddenByDefault`,
 * también las anidadas en un grupo (`columns`). El id se resuelve como lo hace
 * TanStack: `id`, o `accessorKey` con los puntos cambiados por `_`, o el
 * `header` cuando es un string. Sin ninguna columna marcada devuelve `{}`.
 */
function columnDefId<TData, TValue>(column: ColumnDef<TData, TValue>): string | undefined {
  const accessorKey =
    "accessorKey" in column && typeof column.accessorKey === "string"
      ? column.accessorKey
      : undefined;
  return (
    column.id ??
    accessorKey?.replace(/\./g, "_") ??
    (typeof column.header === "string" ? column.header : undefined)
  );
}

function initialColumnVisibility<TData, TValue>(
  columns: ColumnDef<TData, TValue>[],
  visibility: VisibilityState = {}
): VisibilityState {
  for (const column of columns) {
    if ("columns" in column && Array.isArray(column.columns)) {
      initialColumnVisibility(column.columns, visibility);
    }
    if (!column.meta?.hiddenByDefault) continue;
    const id = columnDefId(column);
    if (id) {
      visibility[id] = false;
    } else if (process.env.NODE_ENV !== "production") {
      console.warn(
        "[DataTable] `meta.hiddenByDefault` en una columna sin `id`, `accessorKey` ni `header` string: no se puede ocultar y se queda visible."
      );
    }
  }
  return visibility;
}

/**
 * SOLO modo servidor (EC-1070). Ids de las columnas con `meta.hiddenByDefault`
 * cuyo filtro de servidor (`meta.serverFilter`) está activo en `filterValues`,
 * también las anidadas en un grupo. Su filtro solo se ve en su encabezado (el
 * modo servidor no tiene chips "Filtrado por"): con la columna oculta, un
 * filtro llegado por la URL acotaría la lista sin dejar rastro.
 */
function hiddenByDefaultColumnsWithActiveFilter<TData, TValue>(
  columns: ColumnDef<TData, TValue>[],
  filterValues: Readonly<Record<string, string>>,
  ids: string[] = []
): string[] {
  for (const column of columns) {
    if ("columns" in column && Array.isArray(column.columns)) {
      hiddenByDefaultColumnsWithActiveFilter(column.columns, filterValues, ids);
    }
    const filterKey = column.meta?.serverFilter;
    if (!column.meta?.hiddenByDefault || !filterKey || filterValues[filterKey] === undefined) continue;
    const id = columnDefId(column);
    if (id) ids.push(id);
  }
  return ids;
}

export function DataTable<TData, TValue>({
  columns,
  data,
  baseDataCount,
  rowsInert = false,
  searchPlaceholder = "Buscar...",
  searchAlwaysExpanded = true,
  actionButton,
  filterConfig,
  getRowSearchText,
  onActiveFiltersChange,
  onRefetch,
  isRefetching,
  ref,
  onVisibleColumnsChange,
  isLoadingOverlay = false,
  loadingTitle,
  loadingMessage,
  paginationResetKey,
  emptyMessage,
  isLoading = false,
  isError = false,
  errorTitle,
  errorMessage,
  loadingAriaLabel,
  onErrorRetry,
  getRowId,
  serverPagination,
  server,
  defaultPageSize = 20,
  density = "compact",
  framed = true,
  fillHeight = false,
  fillHeightBodyClassName,
}: DataTableProps<TData, TValue>) {
  const searchInputId = useId();
  const columnsMenuId = `${searchInputId}-columns-menu`;

  // State for sorting, filtering, and column visibility
  const [sorting, setSorting] = useState<SortingState>([]);
  const [globalFilter, setGlobalFilter] = useState("");
  // Las columnas con `meta.hiddenByDefault` arrancan ocultas (siguen en el
  // selector "Mostrar/Ocultar"). Sin esa clave el estado inicial es `{}`, igual
  // que siempre. Solo siembra el estado: no reacciona si `columns` cambia.
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>(() =>
    initialColumnVisibility(columns)
  );
  // Modo servidor: una columna oculta de inicio cuyo filtro está activo (por
  // la URL o puesto por el usuario) se muestra, para que el filtro se vea y se
  // pueda quitar desde su encabezado. Se ajusta el estado durante el render
  // (no en un efecto): queda visible aunque el filtro se quite después, y el
  // usuario puede volver a ocultarla desde el selector. Una columna sin filtro
  // activo respeta lo que el usuario eligió.
  const columnsToReveal = server?.filters
    ? hiddenByDefaultColumnsWithActiveFilter(columns, server.filters.values).filter(
        (id) => columnVisibility[id] === false
      )
    : [];
  if (columnsToReveal.length > 0) {
    setColumnVisibility((prev) => {
      const next = { ...prev };
      for (const id of columnsToReveal) next[id] = true;
      return next;
    });
  }
  const [columnOrder, setColumnOrder] = useState<ColumnOrderState>([]);
  // Estado NATIVO de TanStack para filtros por columna (distinto del
  // mecanismo de chips `activeFilters`/`filterConfig` de abajo). Columnas que
  // no declaran `filterFn` ni llaman `column.setFilterValue()` nunca lo
  // pueblan, así que para los 69 consumidores que no lo usan esto es un
  // no-op idéntico a no tenerlo — lo consume `getFilteredRowModel` más abajo.
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  // Etiqueta legible del valor de cada filtro de columna activo, que reporta
  // su `ColumnHeaderFilter` (la tabla solo conoce el valor crudo). Alimenta los
  // chips "Filtrado por" de abajo del toolbar.
  const [filterValueLabels, setFilterValueLabels] = useState<Record<string, string>>({});
  const reportFilterValueLabel = useCallback((columnId: string, label: string | undefined) => {
    setFilterValueLabels((prev) => {
      if (prev[columnId] === label) return prev;
      const next = { ...prev };
      if (label === undefined) delete next[columnId];
      else next[columnId] = label;
      return next;
    });
  }, []);
  // Última opción vista con el valor elegido de cada filtro de columna (ver
  // `getRememberedFilterOption` en `DataTableModeContext`). En un ref: escribirla
  // no repinta nada, y los encabezados la leen al montarse.
  const rememberedFilterOptionsRef = useRef<Record<string, ColumnFilterOption>>({});
  const getRememberedFilterOption = useCallback(
    (columnId: string) => rememberedFilterOptionsRef.current[columnId],
    []
  );
  const rememberFilterOption = useCallback((columnId: string, option: ColumnFilterOption) => {
    rememberedFilterOptionsRef.current[columnId] = option;
  }, []);
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: defaultPageSize,
  });
  // Clases derivadas de `density`, de las tablas de arriba.
  // `meta.compactPadding`: 8px por lado en el encabezado y la celda de ESA
  // columna (el relleno vertical no cambia). Opt-in: sin ella, el relleno de
  // siempre.
  const paddingClsFor = (
    meta: { compactPadding?: boolean } | undefined,
    paddings: { normal: string; compact: string },
  ) => (meta?.compactPadding ? paddings.compact : paddings.normal);
  const bodyTextCls = density === "comfortable" ? "text-sm" : "text-[13px]";
  // ── Modo panel (diseño aprobado) ──────────────────────────────────────────
  // Altura mínima de fila SOLO en modo panel (`framed`, ver la doc de la
  // prop). La alineación NO depende del modo: izquierda salvo que la columna
  // declare `meta.align` (ver arriba). La altura en cada `<td>` (`h-10`, 40px,
  // en la densidad compacta; `h-12` en la estándar) actúa como mínimo en
  // layout de tabla: la fila crece si el contenido es más alto (las celdas de
  // dos renglones). Lo que consigue es que las filas de un solo renglón tengan
  // la misma altura en todas las tablas del mismo diseño, y que la altura no
  // dependa de qué columna esté visible.
  const rowMinHeightCls = framed ? PANEL_ROW_MIN_HEIGHT_CLS[density] : "";

  // Reset pagination when paginationResetKey changes
  const previousPaginationResetKeyRef = useRef(paginationResetKey);
  useEffect(() => {
    if (paginationResetKey === undefined) return;
    if (previousPaginationResetKeyRef.current === paginationResetKey) return;
    previousPaginationResetKeyRef.current = paginationResetKey;
    setPagination((prev) => ({ ...prev, pageIndex: 0 }));
  }, [paginationResetKey]);
  // `hasMounted` arranca en `false` en el servidor Y en el primer render del
  // cliente; el efecto lo pone en `true` una sola vez, ya hidratado. Sirve para
  // desactivar el desajuste de hidratación del botón "Actualizar datos":
  // `isRefetching` (el `isFetching` OPTIMISTA de React Query) es un valor que el
  // servidor y el primer render del cliente pueden calcular DISTINTO —depende del
  // estado de la caché en ese instante—, y estaba enlazado directamente al
  // atributo DOM `disabled` (y a la clase `animate-spin`, que también es
  // hidratable). Al enmascararlo con `hasMounted` (ver `isButtonRefetching`),
  // ambos lados pintan el MISMO primer frame por construcción; el estado real
  // solo entra tras montar. No se toca la estrategia de datos (SSR/CSR) — solo el
  // render del botón.
  const [hasMounted, setHasMounted] = useState(false);
  useEffect(() => {
    setHasMounted(true);
  }, []);
  // Estado de refetch que ve el botón "Actualizar datos". `false` garantizado en
  // el primer render (servidor y cliente) porque `hasMounted` lo es; el valor
  // real de `isRefetching` solo entra tras hidratar.
  const isButtonRefetching = hasMounted && Boolean(isRefetching);
  const [draggedColumnId, setDraggedColumnId] = useState<string | null>(null);
  const [dragOverColumnId, setDragOverColumnId] = useState<string | null>(null);
  const [isSearchExpanded, setIsSearchExpanded] = useState(false);
  const [isFilterExpanded, setIsFilterExpanded] = useState(false);
  const [filterContentHeight, setFilterContentHeight] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const filterContentRef = useRef<HTMLDivElement>(null);

  // ── Filter state (Notion-style) ───────────────────────────────────────────
  const [activeFilters, setActiveFilters] = useState<DataTableActiveFilter[]>([]);
  const [isAddFilterOpen, setIsAddFilterOpen] = useState(false);
  const [pendingFilterId, setPendingFilterId] = useState<string | null>(null);
  const [isValueDropdownOpen, setIsValueDropdownOpen] = useState(false);
  const addFilterBtnRef = useRef<HTMLButtonElement>(null);
  const addFilterDropdownRef = useRef<HTMLDivElement>(null);
  const valueDropdownRef = useRef<HTMLDivElement>(null);

  const activeConfigIds = useMemo(
    () => new Set(activeFilters.map((f) => f.configId)),
    [activeFilters]
  );

  const availableFilters = useMemo(
    () => (filterConfig ?? []).filter((fc) => !activeConfigIds.has(fc.id)),
    [filterConfig, activeConfigIds]
  );

  const pendingConfig = useMemo(
    () => (pendingFilterId ? filterConfig?.find((fc) => fc.id === pendingFilterId) ?? null : null),
    [pendingFilterId, filterConfig]
  );

  const activeFilterConfigs = useMemo(
    () =>
      activeFilters
        .map((af) => {
          const config = filterConfig?.find((fc) => fc.id === af.configId);
          if (!config) return null;
          const option = config.options.find((o) => o.value === af.value);
          return { ...af, label: config.label, valueLabel: option?.label ?? af.value };
        })
        .filter(Boolean) as (DataTableActiveFilter & { label: string; valueLabel: string })[],
    [activeFilters, filterConfig]
  );

  const allFiltersActive = filterConfig && filterConfig.length > 0 && availableFilters.length === 0;

  // ── Filter data internally ────────────────────────────────────────────────
  const filteredData = useMemo(() => {
    if (activeFilters.length === 0) return data;
    return data.filter((row) =>
      activeFilters.every((af) => {
        const rowValue = (row as Record<string, unknown>)[af.configId];
        return String(rowValue) === af.value;
      })
    );
  }, [data, activeFilters]);


  // State for columns dropdown
  const [isColumnsOpen, setIsColumnsOpen] = useState(false);
  const columnsDropdownRef = useRef<HTMLDivElement>(null);
  const columnsBtnRef = useRef<HTMLButtonElement>(null);
  const previousVisibleColumnsSignatureRef = useRef("");

  // Close columns dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        columnsDropdownRef.current &&
        !columnsDropdownRef.current.contains(event.target as Node) &&
        columnsBtnRef.current &&
        !columnsBtnRef.current.contains(event.target as Node)
      ) {
        setIsColumnsOpen(false);
      }
    };

    // Add event listener when dropdown is open
    if (isColumnsOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    // Remove event listener when dropdown is closed
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isColumnsOpen]);

  // Close filter dropdowns when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;

      // Add Filter dropdown
      if (
        isAddFilterOpen &&
        addFilterDropdownRef.current &&
        !addFilterDropdownRef.current.contains(target) &&
        addFilterBtnRef.current &&
        !addFilterBtnRef.current.contains(target)
      ) {
        setIsAddFilterOpen(false);
      }
    };

    if (isAddFilterOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isAddFilterOpen]);

  // ── Modo de paginación de servidor ────────────────────────────────────────
  // En este modo `data` ya es solo la página actual (el llamador paginó en el
  // servidor). Se anula la paginación en cliente mostrando TODAS las filas
  // recibidas en una sola "página" interna, para no recortar dos veces; el
  // sorting y la búsqueda siguen operando sobre la página vigente.
  const isServerPaginated = serverPagination !== undefined;
  // ── Modo servidor (`server`) ──────────────────────────────────────────────
  // Igual que arriba, `data` es solo la página actual, pero aquí TanStack lo
  // sabe (`manualPagination` + `rowCount`): no recorta, y la página y el tamaño
  // son los que dicta el llamador.
  const isServerMode = server !== undefined;
  // El pager lo controla el llamador (cualquiera de los dos modos de servidor).
  const isServerPaged = isServerMode || isServerPaginated;
  const effectivePagination = isServerMode
    ? {
        pageIndex: Math.max(0, server.pagination.page - 1),
        pageSize: server.pagination.pageSize,
      }
    : isServerPaginated
    ? { pageIndex: 0, pageSize: Math.max(data.length, 1) }
    : pagination;

  // TRAMPA CONOCIDA — `getColumnCanGlobalFilter` de TanStack (sin configurar
  // aquí, así que rige el default) decide si una columna participa en la
  // búsqueda global mirando SOLO el valor de `flatRows[0]` y exigiendo
  // `typeof value === "string" | "number"`. Como `typeof null === "object"`,
  // una columna cuyo campo es `null` en la primera fila queda excluida de la
  // búsqueda EN TODAS las filas, no solo en esa. Convención establecida en el
  // proyecto para columnas sobre campos nullable: convertir de
  // `accessorKey`/`accessor("campo")` a `accessor((row) => row.campo ?? "", {
  // id: "campo", ... })`, colapsando el valor ausente a `""` (nunca
  // `undefined`, que tampoco pasa el filtro) y fijando `id` explícito para
  // conservar la visibilidad/orden de columna que guarda esta tabla. Ver
  // `CorteMangaOrderColumns.tsx` para el caso canónico documentado. Esto se
  // resuelve por columna, no aquí, para no arriesgar un cambio de
  // comportamiento compartido por los 69 consumidores de `DataTable`.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data: filteredData,
    columns,
    // Omitido → TanStack usa el índice posicional (comportamiento previo, no
    // regresa para los consumidores que no lo pasan).
    getRowId,
    state: {
      sorting,
      globalFilter,
      columnFilters,
      columnVisibility,
      columnOrder,
      pagination: effectivePagination,
    },
    columnResizeMode: "onChange",
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    onColumnOrderChange: setColumnOrder,
    onPaginationChange: setPagination,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    // Solo con `getRowSearchText`: la búsqueda compara contra el texto de la
    // fila. Sin la prop no se añade ninguna opción (búsqueda por columnas).
    ...(getRowSearchText && !isServerMode ? rowSearchTextTableOptions(getRowSearchText) : {}),
    // Solo en modo servidor: sin `server` no se añade ninguna opción y la
    // tabla queda configurada exactamente igual que antes.
    ...(isServerMode
      ? {
          manualPagination: true,
          rowCount: server.pagination.total ?? 0,
          // Las filas llegan ya ordenadas y filtradas: TanStack no debe
          // reordenar ni filtrar la página.
          manualSorting: true,
          manualFiltering: true,
        }
      : {}),
  });

  // Function to handle column reordering
  const moveColumn = (draggedId: string, targetId: string) => {
    const newColumnOrder = [...table.getAllLeafColumns().map((c) => c.id)];
    const draggedIndex = newColumnOrder.indexOf(draggedId);
    const targetIndex = newColumnOrder.indexOf(targetId);

    if (draggedIndex === -1 || targetIndex === -1) return;

    newColumnOrder.splice(draggedIndex, 1);
    newColumnOrder.splice(targetIndex, 0, draggedId);

    setColumnOrder(newColumnOrder);
  };

  const serverSorting = isServerMode ? server.sorting : undefined;
  const serverSearch = isServerMode ? server.search : undefined;
  const serverFilters = isServerMode ? server.filters : undefined;
  // Lo que ven los encabezados (`ColumnHeaderFilter`) de esta tabla.
  const tableMode = useMemo<DataTableModeContextValue>(
    () =>
      isServerMode
        ? { mode: "server", filters: serverFilters }
        : isServerPaginated
        ? SERVER_PAGINATION_TABLE_MODE
        : {
            mode: "client",
            columnFilters,
            reportFilterValueLabel,
            getRememberedFilterOption,
            rememberFilterOption,
          },
    [
      isServerMode,
      isServerPaginated,
      serverFilters,
      columnFilters,
      reportFilterValueLabel,
      getRememberedFilterOption,
      rememberFilterOption,
    ]
  );
  // Solo en desarrollo: una clave de `meta.serverSort` / `meta.serverFilter`
  // que la lista no conoce se ignora (la columna no ordena, o su filtro no
  // hace nada), así que se avisa por consola con la columna y la clave.
  const serverMetaWarnings =
    process.env.NODE_ENV !== "production" && isServerMode
      ? table
          .getAllLeafColumns()
          .flatMap((column) => {
            const { serverSort, serverFilter } = column.columnDef.meta ?? {};
            return [
              serverSort !== undefined &&
              !serverSorting?.fields.includes(serverSort) &&
              // Deshabilitado a propósito y con motivo: no es una errata.
              serverSorting?.disabledReasons?.[serverSort] === undefined
                ? `columna "${column.id}": meta.serverSort "${serverSort}" no está en los campos de orden de la lista`
                : null,
              serverFilter !== undefined &&
              serverFilters?.keys !== undefined &&
              !serverFilters.keys.includes(serverFilter)
                ? `columna "${column.id}": meta.serverFilter "${serverFilter}" no es un filtro de la lista`
                : null,
            ].filter((warning) => warning !== null);
          })
          .join("\n")
      : "";
  useEffect(() => {
    if (serverMetaWarnings) console.warn(`[DataTable] ${serverMetaWarnings}`);
  }, [serverMetaWarnings]);
  // Buscador fijo de la izquierda: el de siempre en cliente (filtra en
  // memoria); en modo servidor, el mismo input controlado por `server.search`.
  // Con la `serverPagination` obsoleta, o sin `server.search`, no hay buscador.
  const showFixedSearch = isServerMode
    ? serverSearch !== undefined
    : !isServerPaginated && searchAlwaysExpanded;
  const searchValue = serverSearch ? serverSearch.value : globalFilter ?? "";
  // Estado vacío en modo servidor: "sin coincidencias" si la consulta lleva
  // criterios, "sin datos" si no. `data.length` no sirve para distinguirlos:
  // es solo la página.
  // El término es el CONSULTADO, no lo que se está tecleando: el vacío habla
  // de la respuesta que hay en pantalla.
  const serverSearchTerm = (serverSearch?.committedValue ?? serverSearch?.value ?? "").trim();
  const serverEmptyMessage = !isServerMode
    ? ""
    : server.idleMessage !== undefined
    ? server.idleMessage
    : server.hasActiveCriteria
    ? serverSearchTerm.length > 0 && Object.keys(serverFilters?.values ?? {}).length === 0
      ? `No se encontraron resultados para ${serverSearchTerm}`
      : "No hay resultados con los filtros aplicados"
    : server.pagination.page > 1
    ? "Esta página ya no tiene registros"
    : emptyMessage ?? "No hay elementos para mostrar";

  const visibleRows = table.getRowModel().rows;
  const visibleColumns = table.getVisibleLeafColumns();

  // Filas tras búsqueda + filtros + orden y ANTES de paginar (en TanStack:
  // core → filtered → sorted → paginated; sin grouping/expansion aquí, el
  // modelo pre-paginación es exactamente el ordenado). `getRowModel()` ya
  // viene recortado a la página actual, por eso no sirve para exportar. Se
  // lee del `table` (instancia estable) al invocar el getter, así siempre
  // refleja los datos y el estado vigentes.
  useImperativeHandle(
    // Cada modo tipa su propio handle (ver `DataTableProps`); aquí llega la
    // unión de ambos.
    ref as Ref<DataTableHandle<TData> | DataTableServerHandle<TData>> | undefined,
    () =>
      isServerMode
        ? {
            getPageRows: () => table.getRowModel().rows.map((row) => row.original),
          }
        : {
            getFilteredRows: () =>
              table.getPrePaginationRowModel().rows.map((row) => row.original),
          },
    [table, isServerMode]
  );
  const hasBaseData = baseDataCount !== undefined ? baseDataCount > 0 : data.length > 0;
  // Cuándo el área de filas conserva su altura propia (`h-120`, o
  // `fillHeightBodyClassName` con `fillHeight`) en vez de colapsar al contenido.
  const keepsBodyHeight =
    isServerMode || visibleRows.length > 0 || isLoadingOverlay || hasBaseData;
  // En modo servidor el pie habla del TOTAL de la consulta y de la posición de
  // la página dentro de él; las filas que hay en memoria son solo esa página.
  const totalRows = isServerMode
    ? server.pagination.total ?? 0
    : table.getFilteredRowModel().rows.length;
  const startRow = isServerMode
    ? data.length === 0
      ? 0
      : (Math.max(1, server.pagination.page) - 1) * server.pagination.pageSize + 1
    : totalRows === 0
    ? 0
    : pagination.pageIndex * pagination.pageSize + 1;
  const endRow = isServerMode
    ? data.length === 0
      ? 0
      : startRow + data.length - 1
    : totalRows === 0
    ? 0
    : Math.min(totalRows, (pagination.pageIndex + 1) * pagination.pageSize);
  const pageCount = isServerMode
    ? Math.max(1, Math.ceil(totalRows / Math.max(1, server.pagination.pageSize)))
    : isServerPaginated
    ? Math.max(1, serverPagination.pageCount)
    : table.getPageCount();
  // Se acota al rango válido para nunca MOSTRAR un estado imposible (p. ej.
  // "Página 8 de 3") si el consumidor pasa una página fuera de rango; también
  // hace que "anterior/siguiente" partan de una base sensata. En cliente ya es
  // válida (no-op). NO se corrige el estado del consumidor por cuenta propia
  // (no se llama a `onPageChange` solo): eso sigue siendo su responsabilidad.
  const currentPage = isServerMode
    ? Math.min(Math.max(1, server.pagination.page), pageCount)
    : isServerPaginated
    ? Math.min(Math.max(1, serverPagination.currentPage), pageCount)
    : pagination.pageIndex + 1;

  // El pager permanece visible en modo servidor aunque la página actual venga
  // vacía (p. ej. tras encogerse el conjunto), para no dejar al usuario sin
  // forma de volver a una página con datos. En cliente conserva el gate por datos.
  const showPager = isServerPaged || hasBaseData;

  // ── Controles del pager: en modo servidor delegan en `onPageChange`; en
  //    cliente, en la paginación interna de la tabla. ────────────────────────
  const canPreviousPage = isServerPaged
    ? currentPage > 1
    : table.getCanPreviousPage();
  const canNextPage = isServerPaged
    ? currentPage < pageCount
    : table.getCanNextPage();
  const pagerBusy = isServerMode
    ? Boolean(server.isTransitioning)
    : isServerPaginated
    ? Boolean(serverPagination.isFetching)
    : false;
  const requestServerPage = isServerMode
    ? server.pagination.onPageChange
    : isServerPaginated
    ? serverPagination.onPageChange
    : undefined;
  const goToPage = (targetPage: number) => {
    if (requestServerPage) requestServerPage(targetPage);
    else table.setPageIndex(targetPage - 1);
  };
  const goToPreviousPage = () =>
    requestServerPage ? requestServerPage(currentPage - 1) : table.previousPage();
  const goToNextPage = () =>
    requestServerPage ? requestServerPage(currentPage + 1) : table.nextPage();
  const visibleColumnsSignature = useMemo(
    () => visibleColumns.map((column) => column.id).join("|"),
    [visibleColumns]
  );

  const getPaginationItems = (current: number, total: number) => {
    const items: Array<number | "ellipsis"> = [];
    if (total <= 7) {
      for (let i = 1; i <= total; i += 1) {
        items.push(i);
      }
      return items;
    }

    const start = Math.max(2, current - 1);
    const end = Math.min(total - 1, current + 1);

    items.push(1);

    if (start > 2) {
      items.push("ellipsis");
    }

    for (let i = start; i <= end; i += 1) {
      items.push(i);
    }

    if (end < total - 1) {
      items.push("ellipsis");
    }

    items.push(total);
    return items;
  };

  const getColumnLabel = useCallback((column: (typeof visibleColumns)[number]) => {
    // El cast queda solo por `accessorKey`, que la unión `ColumnDef` no
    // expone; `meta` ya viene tipado globalmente (`tanstack-table.d.ts`).
    const columnDef = column.columnDef as ColumnDef<TData, unknown> & {
      accessorKey?: string;
    };

    if (typeof columnDef.meta?.label === "string" && columnDef.meta.label.trim().length > 0) {
      return columnDef.meta.label;
    }

    if (typeof columnDef.header === "string" && columnDef.header.trim().length > 0) {
      return columnDef.header;
    }

    const rawLabel = columnDef.accessorKey ?? column.id;
    return rawLabel
      .replace(/_/g, " ")
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .trim()
      .split(/\s+/)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");
  }, []);

  useEffect(() => {
    if (!onVisibleColumnsChange) return;
    if (previousVisibleColumnsSignatureRef.current === visibleColumnsSignature) return;
    previousVisibleColumnsSignatureRef.current = visibleColumnsSignature;

    const getColumnDef = (
      column: (typeof visibleColumns)[number]
    ): ColumnDef<TData, unknown> & {
      accessorKey?: string;
      accessorFn?: (originalRow: TData, index: number) => unknown;
    } => column.columnDef as ColumnDef<TData, unknown> & {
      accessorKey?: string;
      accessorFn?: (originalRow: TData, index: number) => unknown;
    };

    const mappedColumns = visibleColumns.map((column) => ({
      id: column.id,
      header: getColumnLabel(column),
      accessorKey:
        typeof getColumnDef(column).accessorKey === "string" ? getColumnDef(column).accessorKey : undefined,
      accessorFn: getColumnDef(column).accessorFn,
    }));
    onVisibleColumnsChange(mappedColumns);
  }, [
    onVisibleColumnsChange,
    visibleColumns,
    visibleColumnsSignature,
    getColumnLabel,
  ]);

  // Notify parent when active filters change
  useEffect(() => {
    onActiveFiltersChange?.(activeFilters);
  }, [activeFilters, onActiveFiltersChange]);

  // Measure filter content height for animation
  useEffect(() => {
    if (filterContentRef.current) {
      setFilterContentHeight(filterContentRef.current.scrollHeight);
    }
  }, [filterConfig, activeFilterConfigs, isValueDropdownOpen, pendingConfig]);

  const paginationItems = useMemo(
    () => getPaginationItems(currentPage, pageCount),
    [currentPage, pageCount]
  );

  return (
    <DataTableModeContext.Provider value={tableMode}>
    <div
      className={
        (framed
          ? "rounded-2xl border border-slate-200 dark:border-white/20 shadow-sm bg-white dark:bg-black overflow-hidden"
          : "") + (fillHeight ? " h-full flex flex-col" : "")
      }
    >
      <div
        className={
          "flex flex-col lg:flex-row lg:items-center " +
          // `justify-between` solo cuando el buscador fijo de la izquierda
          // existe; en modo servidor no se renderiza y un único hijo con
          // `between` quedaría pegado a la IZQUIERDA en vez de a la derecha.
          (showFixedSearch ? "justify-between" : "justify-end") +
          " gap-4 shrink-0 " +
          (framed
            ? "p-4 border-b border-slate-100 dark:border-slate-800"
            : "mb-4")
        }
      >
      {/* La tabla NO pinta título: el encabezado de la página lo pone el
          `Header` global (`HeaderTitle`, por ruta) o la vista que la monta
          (p. ej. `ConfigDetailView`). Buscador siempre visible: vive en el
          extremo IZQUIERDO de la barra (no junto a los íconos de la derecha)
          — el resto del toolbar se agrupa aparte más abajo. El buscador
          colapsable (`searchAlwaysExpanded={false}`) sigue integrado con los
          íconos. */}
      {showFixedSearch && (
        <div className="relative shrink-0 w-full lg:w-auto">
          <SearchIcon className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <input
            ref={searchInputRef}
            id={searchInputId}
            type="search"
            value={searchValue}
            onChange={(e) =>
              serverSearch
                ? serverSearch.onChange(e.target.value)
                : setGlobalFilter(e.target.value)
            }
            // Solo modo servidor: Enter consulta ya, sin esperar el debounce.
            onKeyDown={
              serverSearch
                ? (e) => {
                    if (e.key === "Enter") serverSearch.onChange(e.currentTarget.value, "now");
                  }
                : undefined
            }
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="block w-full sm:w-72 py-1.5 pl-9 pr-9 text-sm leading-5 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-white/5 text-slate-900 dark:text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500/50 focus:border-sky-500 transition-shadow [&::-webkit-search-cancel-button]:hidden [-moz-appearance:textfield]"
          />
          {searchValue && (
            <button
              type="button"
              onClick={() =>
                serverSearch ? serverSearch.onChange("", "now") : setGlobalFilter("")
              }
              className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 transition-colors"
              aria-label="Limpiar búsqueda"
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          )}
        </div>
      )}
        <div className="flex flex-col lg:flex-row lg:items-center gap-3 w-full lg:w-auto">
          <div className="w-full lg:w-auto overflow-x-auto lg:overflow-visible pb-1">
            <div className="flex items-center justify-end gap-2 min-w-max">
            {/* Búsqueda colapsable: solo con `searchAlwaysExpanded={false}`
                (vía de escape; el buscador fijo por defecto ya se renderizó
                ARRIBA, en el extremo izquierdo de la barra). Ambas se OCULTAN
                en modo servidor: filtrarían solo la página actual (no la
                consulta completa), haciendo creer que un registro de otra
                página "no existe". Aún no hay búsqueda server-side para
                estos reportes. */}
            {!isServerPaged && !searchAlwaysExpanded && (
            <div className="flex items-center gap-0">
              <button
                type="button"
                onClick={() => {
                    const willExpand = !isSearchExpanded;
                    setIsSearchExpanded(willExpand);
                    if (willExpand) {
                      setTimeout(() => searchInputRef.current?.focus(), 300);
                    }
                  }}
                  className={`inline-flex items-center justify-center p-2 cursor-pointer transition-all duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-sky-500 focus:ring-offset-2 disabled:opacity-60 disabled:cursor-not-allowed border border-slate-200 dark:border-white/10 bg-white dark:bg-white/5 hover:bg-slate-50 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 shadow-sm shrink-0 ${
                    isSearchExpanded
                      ? "rounded-l-xl rounded-r-none border-r-0"
                      : "rounded-xl"
                  }`}
                  aria-label={isSearchExpanded ? "Cerrar búsqueda" : "Buscar"}
                >
                  <SearchIcon className="w-4 h-4 shrink-0" />
                </button>
                <div
                  className="overflow-hidden transition-all duration-300 ease-in-out"
                  style={{
                    width: isSearchExpanded ? "16rem" : "0px",
                    opacity: isSearchExpanded ? 1 : 0,
                  }}
                >
                  <div className="relative">
                    <input
                      ref={searchInputRef}
                      id={searchInputId}
                      type="search"
                      value={globalFilter ?? ""}
                      onChange={(e) => setGlobalFilter(e.target.value)}
                      placeholder={searchPlaceholder}
                      aria-label={searchPlaceholder}
                      className="block w-64 py-1.5 pl-1.5 pr-9 text-sm leading-5 border border-slate-200 dark:border-white/10 bg-white dark:bg-white/5 text-slate-900 dark:text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-sky-500/50 focus:border-sky-500 transition-shadow [&::-webkit-search-cancel-button]:hidden [-moz-appearance:textfield] rounded-r-xl border-l-0"
                    />
                    {globalFilter && (
                      <button
                        type="button"
                        onClick={() => setGlobalFilter("")}
                        className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600 transition-colors"
                        aria-label="Limpiar búsqueda"
                      >
                        <CloseIcon className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
            {/* /búsqueda */}

            {!isServerPaged && filterConfig && filterConfig.length > 0 && (
              <Button
                variant="secondary"
                size="icon"
                onClick={() => setIsFilterExpanded(!isFilterExpanded)}
                aria-expanded={isFilterExpanded}
                aria-label="Filtros"
                className={`transition-colors shrink-0 ${
                  isFilterExpanded
                    ? "bg-sky-100 dark:bg-sky-500/20 border-sky-300 dark:border-sky-500/40 text-sky-600 dark:text-sky-400"
                    : ""
                }`}
              >
                <FilterIcon className="w-4 h-4 shrink-0" />
              </Button>
            )}
            {onRefetch && (
              <Button
                variant="secondary"
                size="icon"
                onClick={() => onRefetch()}
                // Enmascarado con `hasMounted`: en el primer render (servidor y
                // cliente) vale `false` de forma determinista —el botón se pinta
                // habilitado y sin girar—, y solo tras hidratar refleja el
                // `isRefetching` real. Con esto `disabled` y `animate-spin` (ambos
                // atributos hidratables) ya no pueden divergir entre servidor y
                // cliente en el primer frame. Post-hidratación el comportamiento
                // es idéntico al previo: se deshabilita y gira durante un refetch
                // real. Ver la nota de `hasMounted`.
                disabled={isButtonRefetching}
                aria-label="Actualizar datos"
              >
                <SyncIcon className={`w-4 h-4 shrink-0 ${isButtonRefetching ? "animate-spin" : ""}`} />
              </Button>
            )}
            {(isServerMode || hasBaseData) && (
              <>
                <div className="relative">
                  <Button
                    variant="secondary"
                    size="icon"
                    ref={columnsBtnRef}
                    onClick={() => setIsColumnsOpen(!isColumnsOpen)}
                    aria-expanded={isColumnsOpen}
                    aria-controls={columnsMenuId}
                    aria-haspopup="menu"
                    aria-label="Configurar columnas"
                  >
                    <ColumnsSettingsIcon className="w-4 h-4 shrink-0" />
                  </Button>

                  {isColumnsOpen && (
                    <div
                      id={columnsMenuId}
                      ref={columnsDropdownRef}
                      className="absolute right-0 mt-2 w-56 bg-white dark:bg-zinc-900 rounded-xl shadow-xl border border-slate-100 dark:border-slate-800 z-50 overflow-hidden"
                      role="menu"
                      aria-label="Selector de columnas"
                    >
                      <div className="p-3 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-black/20">
                        <h3 className="font-semibold text-sm text-slate-800 dark:text-white">
                          Mostrar/Ocultar
                        </h3>
                      </div>
                      <div className="p-2 max-h-60 overflow-y-auto">
                        {/* Solo las columnas ocultables: una columna con
                            `enableHiding: false` (p. ej. la que lleva el menú de
                            acciones de la fila) no aparece aquí. Sin esa opción,
                            `getCanHide()` es `true` y la lista no cambia. */}
                        {table.getAllLeafColumns().filter((column) => column.getCanHide()).map((column) => {
                          return (
                            <button
                              type="button"
                              key={column.id}
                              className="flex items-center gap-2 px-2 py-2 hover:bg-slate-50 dark:hover:bg-white/5 rounded-lg cursor-pointer"
                              onClick={() => column.toggleVisibility(!column.getIsVisible())}
                              aria-pressed={column.getIsVisible()}
                            >
                              <div
                                className={`w-4 h-4 rounded border flex items-center justify-center transition-colors ${
                                  column.getIsVisible()
                                    ? "bg-sky-500 border-sky-500"
                                    : "border-slate-300 dark:border-slate-600"
                                }`}
                              >
                                {column.getIsVisible() && (
                                  <CheckCircleIcon className="w-3 h-3 text-white" />
                                )}
                              </div>
                              <span className="text-sm text-slate-700 dark:text-slate-300 select-none">
                                {getColumnLabel(column)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
            {actionButton}
            </div>
          </div>
        </div>
      </div>

      {/* ── Separator + Filters Container ───────────────────────────────────── */}
      {!isServerPaged && filterConfig && filterConfig.length > 0 && (
        <div
          className="transition-all duration-300 ease-in-out shrink-0"
          style={{
            maxHeight: isFilterExpanded ? `${filterContentHeight}px` : "0px",
            opacity: isFilterExpanded ? 1 : 0,
            overflow: isFilterExpanded ? "visible" : "hidden",
            pointerEvents: isFilterExpanded ? "auto" : "none",
          }}
        >
          {/* En modo `framed` los chips viven DENTRO del panel: llevan el
              mismo padding horizontal que la barra (`p-4`) y no repiten el
              `<hr>` (la barra ya cierra con `border-b`); su propio `border-b`
              los separa del encabezado de la tabla. Fuera de `framed`, el
              bloque flotante de siempre. */}
          <div ref={filterContentRef} className={framed ? "px-4 py-3 border-b border-slate-100 dark:border-slate-800" : "mb-2"}>
            {!framed && (
              <hr className="border-t border-slate-200 dark:border-white/10 mb-3" />
            )}
            <div className="flex flex-wrap items-center gap-2">
              {/* Active filter chips */}
              {activeFilterConfigs.map((af) => {
                const config = filterConfig?.find((fc) => fc.id === af.configId);
                const options = config?.options ?? [];
                return (
                  <DropdownMenu.Root key={af.configId}>
                    <DropdownMenu.Trigger>
                      <div
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-sky-100 dark:bg-sky-500/20 text-sky-700 dark:text-sky-300 border border-sky-300 dark:border-sky-500/40 cursor-pointer hover:bg-sky-200 dark:hover:bg-sky-500/30 transition-colors group/chip"
                        role="button"
                        tabIndex={0}
                      >
                        <span className="text-[10px] font-semibold text-sky-500 dark:text-sky-400 uppercase tracking-wider">
                          {af.label}:
                        </span>
                        <span>{af.valueLabel}</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveFilters((prev) => prev.filter((f) => f.configId !== af.configId));
                            setPendingFilterId(null);
                            setIsValueDropdownOpen(false);
                          }}
                          className="ml-0.5 rounded-full p-0.5 text-sky-400 hover:text-sky-600 hover:bg-sky-200/50 dark:hover:text-sky-200 dark:hover:bg-sky-500/30 transition-colors"
                          aria-label={`Quitar filtro ${af.label}`}
                        >
                          <CloseIcon className="w-3 h-3" />
                        </button>
                      </div>
                    </DropdownMenu.Trigger>
                    <DropdownMenu.Content
                      align="start"
                      className="bg-white! dark:bg-zinc-900! min-w-40 rounded-xl shadow-xl border border-slate-100 dark:border-slate-800 z-50 p-1"
                    >
                      {options.map((opt) => (
                        <DropdownMenu.Item
                          key={opt.value}
                          onClick={() => {
                            setActiveFilters((prev) =>
                              prev.map((f) =>
                                f.configId === af.configId ? { ...f, value: opt.value } : f
                              )
                            );
                          }}
                          className={menuItemClassName({ selected: opt.value === af.value })}
                        >
                          {opt.label}
                        </DropdownMenu.Item>
                      ))}
                    </DropdownMenu.Content>
                  </DropdownMenu.Root>
                );
              })}

              {/* Value dropdown for pending filter */}
              {isValueDropdownOpen && pendingConfig && (
                <DropdownMenu.Root
                  open={true}
                  onOpenChange={(open) => {
                    if (!open) {
                      setIsValueDropdownOpen(false);
                      setPendingFilterId(null);
                    }
                  }}
                >
                  <DropdownMenu.Trigger>
                    <div
                      ref={valueDropdownRef}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-white dark:bg-zinc-800 border border-slate-300 dark:border-slate-600 shadow-sm cursor-pointer"
                    >
                      <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                        {pendingConfig.label}:
                      </span>
                      <span className="text-slate-400 dark:text-slate-500">Seleccionar...</span>
                    </div>
                  </DropdownMenu.Trigger>
                  <DropdownMenu.Content
                    align="start"
                    className="bg-white! dark:bg-zinc-900! min-w-40 rounded-xl shadow-xl border border-slate-100 dark:border-slate-800 z-50 p-1"
                  >
                    {pendingConfig.options.map((opt) => (
                      <DropdownMenu.Item
                        key={opt.value}
                        onClick={() => {
                          setActiveFilters((prev) => {
                            const existing = prev.find((f) => f.configId === pendingConfig.id);
                            if (existing) {
                              return prev.map((f) =>
                                f.configId === pendingConfig.id ? { ...f, value: opt.value } : f
                              );
                            }
                            return [...prev, { configId: pendingConfig.id, value: opt.value }];
                          });
                          setPendingFilterId(null);
                          setIsValueDropdownOpen(false);
                        }}
                        className={menuItemClassName()}
                      >
                        {opt.label}
                      </DropdownMenu.Item>
                    ))}
                  </DropdownMenu.Content>
                </DropdownMenu.Root>
              )}

              {/* Add Filter button */}
              {availableFilters.length > 0 && (
                <div className="relative">
                  <button
                    ref={addFilterBtnRef}
                    type="button"
                    onClick={() => {
                      setIsAddFilterOpen(!isAddFilterOpen);
                      setIsValueDropdownOpen(false);
                      setPendingFilterId(null);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-slate-500 dark:text-slate-400 border border-dashed border-slate-300 dark:border-slate-600 hover:border-slate-400 dark:hover:border-slate-500 hover:text-slate-700 dark:hover:text-slate-300 transition-colors bg-transparent"
                  >
                    + Añadir filtro
                  </button>

                  {isAddFilterOpen && (
                    <div
                      ref={addFilterDropdownRef}
                      className="absolute left-0 mt-1 w-52 bg-white dark:bg-zinc-900 rounded-xl shadow-xl border border-slate-100 dark:border-slate-800 z-50 overflow-hidden"
                    >
                      <div className="p-1 max-h-60 overflow-y-auto">
                        {availableFilters.map((fc) => (
                          <button
                            key={fc.id}
                            type="button"
                            className="w-full text-left px-3 py-2 text-sm text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/5 rounded-lg transition-colors"
                            onClick={() => {
                              setPendingFilterId(fc.id);
                              setIsAddFilterOpen(false);
                              setIsValueDropdownOpen(true);
                            }}
                          >
                            {fc.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Disabled button when all filters active */}
              {allFiltersActive && (
                <button
                  type="button"
                  disabled
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium text-slate-300 dark:text-slate-600 border border-dashed border-slate-200 dark:border-slate-700 bg-transparent cursor-not-allowed"
                >
                  + Añadir filtro
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Filtros de columna activos (modo cliente) ───────────────────────────
          Un chip por cada filtro de encabezado puesto, para que no se pierda
          de vista qué está acotando la tabla aunque su columna quede fuera de
          pantalla u oculta. La ✕ quita ese filtro; "Limpiar filtros", todos. */}
      {!isServerMode && !isServerPaginated && columnFilters.length > 0 && (
        <div
          role="group"
          aria-label="Filtros activos"
          className={`flex flex-wrap items-center gap-2 shrink-0 ${
            framed ? "px-4 py-2 border-b border-slate-100 dark:border-slate-800" : "mb-2"
          }`}
        >
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Filtrado por:
          </span>
          {columnFilters.map((filter) => {
            const column = table.getColumn(filter.id);
            // Lo que filtra el encabezado (`meta.filterLabel`, p. ej. el
            // nombre que filtra por estatus) o, si no lo dice, la columna.
            const columnName = column
              ? (column.columnDef.meta?.filterLabel ?? getColumnLabel(column))
              : filter.id;
            const valueLabel = filterValueLabels[filter.id];
            return (
              <span
                key={filter.id}
                className="inline-flex items-center gap-1.5 pl-2.5 pr-1 py-1 rounded-lg text-xs font-medium bg-sky-100 dark:bg-sky-500/20 text-sky-700 dark:text-sky-300 border border-sky-300 dark:border-sky-500/40"
              >
                <span className="text-[10px] font-semibold text-sky-500 dark:text-sky-400 uppercase tracking-wider">
                  {columnName}{valueLabel ? ":" : ""}
                </span>
                {valueLabel && <span className="max-w-48 truncate">{valueLabel}</span>}
                <button
                  type="button"
                  onClick={() =>
                    setColumnFilters((prev) => prev.filter((f) => f.id !== filter.id))
                  }
                  className="rounded-full p-0.5 text-sky-500 hover:text-sky-700 hover:bg-sky-200/60 dark:hover:text-sky-200 dark:hover:bg-sky-500/30 transition-colors cursor-pointer"
                  aria-label={`Quitar filtro ${columnName}`}
                >
                  <CloseIcon className="w-3 h-3" />
                </button>
              </span>
            );
          })}
          <button
            type="button"
            onClick={() => setColumnFilters([])}
            className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
          >
            Limpiar filtros
          </button>
        </div>
      )}

      {/* ── Cuerpo: alterna entre error, carga y la tabla ──────────────────────
          El toolbar (búsqueda/filtro/refrescar/columnas + `actionButton`) y, en
          su caso, los chips de filtro ya se renderizaron ARRIBA de forma
          incondicional; aquí solo cambia el ÁREA DE DATOS según el estado de la
          consulta del llamador, para que su `actionButton` siga visible durante
          la carga y el error. El estado VACÍO se maneja dentro del `<tbody>`. */}
      <div className={fillHeight ? "flex-1 min-h-0 flex flex-col" : ""}>
      {!isServerMode && isError ? (
        <div className={framed ? "p-4" : ""}>
          {onErrorRetry ? (
            <ErrorDisplay
              title={errorTitle ?? "Error al cargar los datos"}
              message={errorMessage}
              onRetry={onErrorRetry}
            />
          ) : (
            <ErrorState
              title={errorTitle ?? "Error al cargar los datos"}
              message={errorMessage}
            />
          )}
        </div>
      ) : !isServerMode && isLoading ? (
        <div className={framed ? "p-4" : ""}>
          <div
            className="min-h-120"
            role="status"
            aria-live="polite"
            aria-label={loadingAriaLabel ?? "Cargando"}
          >
            <LoadingSkeleton className="h-120 rounded-2xl" />
          </div>
        </div>
      ) : (
      /* La cabecera (columnas) permanece visible aunque no haya filas; el
         mensaje de vacío se muestra dentro del cuerpo de la tabla. En modo
         `framed` el marco (borde/esquinas/sombra) ya lo puso el contenedor
         exterior, así que aquí solo queda el fondo para el blur del overlay. */
      <div
        className={
          (framed
            ? "relative w-full bg-white dark:bg-black"
            : "relative w-full rounded-2xl border border-slate-200 dark:border-white/20 shadow-sm bg-white dark:bg-black") +
          (fillHeight ? " h-full flex flex-col" : "")
        }
      >
          <div
            className={`overflow-x-auto overflow-y-auto max-w-full bg-white dark:bg-black transition-all ${
              framed ? "" : "rounded-2xl"
            } ${
              fillHeight
                ? fillHeightBodyClassName && keepsBodyHeight
                  ? fillHeightBodyClassName
                  : "flex-1 min-h-0"
                : // La altura fija se conserva también cuando la búsqueda o un
                  // filtro dejan 0 filas (`hasBaseData`): este contenedor es
                  // `overflow-y-auto`, y si colapsara a encabezado + fila de
                  // "sin resultados" recortaría el menú de `ColumnHeaderFilter`
                  // (solo se veían 2 de 6 opciones) justo cuando el usuario
                  // necesita cambiar el filtro. Solo colapsa sin datos base.
                  // En modo servidor la altura es siempre fija: una página
                  // vacía, la carga o el error no deben encoger el panel.
                  keepsBodyHeight
                ? "h-120"
                : ""
            } ${
              isLoadingOverlay ? "blur-sm pointer-events-none select-none" : ""
            }`}
          >
            <table
              className="min-w-full text-left border-collapse bg-white dark:bg-black table-fixed"
              style={{ width: table.getTotalSize() }}
            >
            <thead>
              {table.getHeaderGroups().map((headerGroup) => (
                <tr
                  key={headerGroup.id}
                  className="border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-white/5 text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400"
                >
                  {headerGroup.headers.map((header) => {
                    // Columnas secundarias (p. ej. placeholders sin dato real
                    // todavía) pueden marcarse `meta: { hideOnMobile: true }`
                    // para no competir por espacio en pantallas angostas —
                    // siguen presentes desde `md` en adelante.
                    const columnMeta = header.column.columnDef.meta;
                    // Modo servidor: la columna ordena por el campo de
                    // `ordering` que declara en `meta.serverSort`, y solo si el
                    // endpoint lo acepta (`sorting.fields`). No pasa por el
                    // orden de TanStack: `getCanSort()` exige un accessor que
                    // una columna de servidor no necesita, y el siguiente orden
                    // lo decide el llamador.
                    const serverSortField =
                      serverSorting !== undefined &&
                      columnMeta?.serverSort !== undefined &&
                      serverSorting.fields.includes(columnMeta.serverSort)
                        ? columnMeta.serverSort
                        : undefined;
                    // El campo existe pero ahora no se puede usar: el motivo
                    // que declara el llamador (`sorting.disabledReasons`).
                    const sortDisabledReason =
                      serverSortField === undefined && columnMeta?.serverSort !== undefined
                        ? serverSorting?.disabledReasons?.[columnMeta.serverSort]
                        : undefined;
                    // Con la `serverPagination` obsoleta se desactiva el
                    // ordenamiento: solo ordenaría las filas de la página
                    // actual, dando un "top" parcial engañoso respecto al
                    // conjunto completo.
                    const canSort = isServerMode
                      ? serverSortField !== undefined
                      : !isServerPaginated && header.column.getCanSort();
                    const hideOnMobileCls = columnMeta?.hideOnMobile ? "hidden md:table-cell" : "";
                    const headerAlignCls = HEADER_ALIGN_CLS[columnMeta?.align ?? "left"];
                    const sorted = isServerMode
                      ? serverSortField === undefined
                        ? false
                        : serverSorting?.value === serverSortField
                        ? "asc"
                        : serverSorting?.value === `-${serverSortField}`
                        ? "desc"
                        : false
                      : header.column.getIsSorted();
                    const ariaSortValue =
                      sorted === "asc"
                        ? "ascending"
                        : sorted === "desc"
                        ? "descending"
                        : "none";
                    const handleSortToggle = () => {
                      if (!canSort) return;
                      if (isServerMode) {
                        if (serverSortField !== undefined) serverSorting?.onToggle(serverSortField);
                        return;
                      }
                      header.column.toggleSorting();
                    };

                    return (
                    <th
                      key={header.id}
                      scope="col"
                      draggable={!header.isPlaceholder && !header.column.getIsResizing()}
                      onDragStart={(e) => {
                        if (header.column.getIsResizing()) {
                          e.preventDefault();
                          return;
                        }
                        setDraggedColumnId(header.column.id);
                        e.dataTransfer.setData("columnId", header.column.id);
                        e.dataTransfer.effectAllowed = "move";
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (header.column.id !== draggedColumnId) {
                          setDragOverColumnId(header.column.id);
                        }
                      }}
                      onDragLeave={() => {
                        setDragOverColumnId(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDraggedColumnId(null);
                        setDragOverColumnId(null);
                        const draggedId = e.dataTransfer.getData("columnId");
                        if (draggedId && draggedId !== header.column.id) {
                          moveColumn(draggedId, header.column.id);
                        }
                      }}
                      className={`${paddingClsFor(columnMeta, HEADER_PADDING_CLS[density])} ${hideOnMobileCls} font-semibold transition-colors group/th sticky top-0 z-10 bg-slate-50 dark:bg-zinc-900 ${
                        canSort
                          ? "cursor-pointer select-none hover:text-slate-700 dark:hover:text-slate-300"
                          : sortDisabledReason !== undefined
                          ? "cursor-not-allowed select-none text-slate-400 dark:text-slate-500"
                          : ""
                      } has-[[data-filter-active]]:text-sky-600 dark:has-[[data-filter-active]]:text-sky-400 has-[[data-filter-active]]:bg-sky-50 dark:has-[[data-filter-active]]:bg-sky-950 ${
                        dragOverColumnId === header.column.id
                          ? "border-2 border-sky-500 bg-slate-100 dark:bg-white/10"
                          : ""
                      } ${
                        draggedColumnId === header.column.id ? "opacity-50" : ""
                      }`}
                      onClick={handleSortToggle}
                      onKeyDown={(event) => {
                        if (!canSort) return;
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          handleSortToggle();
                        }
                      }}
                      // Con motivo sigue enfocable, para que se pueda leer
                      // (mismo criterio que `disabledHint` del filtro).
                      tabIndex={canSort || sortDisabledReason !== undefined ? 0 : -1}
                      aria-sort={canSort ? ariaSortValue : undefined}
                      aria-disabled={sortDisabledReason !== undefined ? true : undefined}
                      title={sortDisabledReason}
                      style={{ width: header.getSize() }}
                    >
                      {/* Wrapper flex del encabezado: etiqueta (+ filtro de
                          columna si lo hay) y flecha de orden como UN grupo,
                          que `justify-*` desplaza completo — la flecha queda
                          siempre pegada a la etiqueta, no al borde de la celda.
                          Por eso el contenido de la columna no debe traer
                          `w-full`/`text-*` propios: rompería el grupo. */}
                      <div className={`flex items-center gap-2 ${headerAlignCls}`}>
                        {header.isPlaceholder
                          ? null
                          : flexRender(
                              header.column.columnDef.header,
                              header.getContext()
                            )}

                        {{
                          asc: <ChevronUpIcon className="w-3 h-3" />,
                          desc: <ChevronDownIcon className="w-3 h-3" />,
                        }[sorted as string] ?? null}
                      </div>
                      
                      {/* Column Resizer */}
                      <div
                        onMouseDown={(e) => {
                          e.preventDefault();
                          header.getResizeHandler()(e);
                          e.stopPropagation();
                        }}
                        onTouchStart={(e) => {
                          e.preventDefault();
                          header.getResizeHandler()(e);
                          e.stopPropagation();
                        }}
                        onClick={(e) => e.stopPropagation()}
                        className={`absolute right-0 top-0 h-full w-2 rounded cursor-col-resize touch-none select-none z-10 ${
                          header.column.getIsResizing()
                            ? "bg-sky-500 opacity-100 w-0.5 right-0"
                            : table.getState().columnSizingInfo.isResizingColumn
                            ? "opacity-0 pointer-events-none"
                            : "opacity-0 hover:opacity-100 group-hover/th:opacity-100"
                        }`}
                      >
                          <div className={`h-full w-0.5 mx-auto rounded bg-sky-500/50 ${header.column.getIsResizing() ? "bg-sky-500" : ""}`} />
                      </div>
                    </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
              <tbody
                className={`divide-y divide-slate-100 dark:divide-slate-800 ${bodyTextCls}${
                  rowsInert || (isServerMode && server.isTransitioning)
                    ? " opacity-60 transition-opacity"
                    : ""
                }`}
                aria-busy={isServerMode ? Boolean(server.isTransitioning) : rowsInert || undefined}
                inert={rowsInert || undefined}
              >
                {/* Modo servidor: el error y la carga inicial van AQUÍ, bajo
                    el encabezado, que sigue montado con sus filtros. */}
                {isServerMode && isError ? (
                  <tr>
                    <td colSpan={visibleColumns.length || 1} className="p-4">
                      <ErrorDisplay
                        title={errorTitle ?? "Error al cargar los datos"}
                        message={errorMessage}
                        onRetry={onErrorRetry}
                        secondaryAction={
                          server.hasActiveCriteria || server.pagination.page > 1
                            ? { label: "Limpiar filtros", onClick: server.onClearCriteria }
                            : undefined
                        }
                      />
                    </td>
                  </tr>
                ) : isServerMode && isLoading ? (
                  <tr>
                    <td colSpan={visibleColumns.length || 1} className="p-4">
                      <div
                        role="status"
                        aria-live="polite"
                        aria-label={loadingAriaLabel ?? "Cargando"}
                      >
                        <LoadingSkeleton className="h-96 rounded-2xl" />
                      </div>
                    </td>
                  </tr>
                ) : visibleRows.length > 0 ? (
                  visibleRows.map((row) => (
                    <tr
                      key={row.id}
                      className="hover:bg-slate-50/50 dark:hover:bg-white/5 transition-colors"
                    >
                      {row.getVisibleCells().map((cell) => {
                        const cellMeta = cell.column.columnDef.meta;
                        const hideOnMobileCls = cellMeta?.hideOnMobile ? "hidden md:table-cell" : "";
                        // `text-*` alinea texto e inline; una celda cuyo
                        // contenido sea un contenedor flex (p. ej. el menú de
                        // "Acciones") se centra a sí misma con
                        // `justify-center` — `meta.align` solo alinea el
                        // encabezado con ella.
                        const cellAlignCls = CELL_ALIGN_CLS[cellMeta?.align ?? "left"];
                        return (
                          <td
                            key={cell.id}
                            className={`${paddingClsFor(cellMeta, CELL_PADDING_CLS[density])} ${hideOnMobileCls} ${cellAlignCls} ${rowMinHeightCls}`}
                            style={{ width: cell.column.getSize() }}
                          >
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td
                      colSpan={visibleColumns.length || 1}
                      className="px-6 py-6 text-center text-slate-500 dark:text-slate-400"
                    >
                      {isServerMode ? (
                        <>
                          <span>{serverEmptyMessage}</span>
                          {server.idleMessage !== undefined ? null : server.hasActiveCriteria ? (
                            <button
                              type="button"
                              onClick={server.onClearCriteria}
                              className="ml-2 font-medium text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                            >
                              Limpiar filtros
                            </button>
                          ) : server.pagination.page > 1 ? (
                            <button
                              type="button"
                              onClick={() => server.pagination.onPageChange(1)}
                              className="ml-2 font-medium text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                            >
                              Ir a la primera página
                            </button>
                          ) : null}
                        </>
                      ) : !hasBaseData
                        ? emptyMessage ?? "No hay elementos para mostrar"
                        : globalFilter.trim().length > 0
                        ? `No se encontraron resultados para ${globalFilter}`
                        : "No se encontraron resultados"}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {isLoadingOverlay && (
            <div className="absolute inset-0 z-30 flex items-center justify-center rounded-2xl bg-white/35 dark:bg-black/35 backdrop-blur-sm">
              <Loader
                className="h-full w-full"
                title={loadingTitle ?? "Procesando"}
                message={loadingMessage ?? "Espera un momento..."}
              />
            </div>
          )}
        </div>
      )}
      </div>

      {showPager && !isLoading && !isError && (
        <div
          className={
            "flex flex-col sm:flex-row items-center justify-between gap-4 shrink-0 " +
            (framed ? "p-4 border-t border-slate-100 dark:border-slate-800" : "mt-6")
          }
        >
          <div className="text-sm text-slate-500 dark:text-slate-400">
            {isServerPaginated
              ? `Página ${currentPage} de ${pageCount}`
              : `Mostrando ${startRow}-${endRow} de ${totalRows}`}
          </div>
          <div className="w-full sm:w-auto overflow-x-auto">
            <div className="flex items-center justify-end gap-3 min-w-max">
            {/* Selector de filas por página: en cliente cambia la paginación
                interna; en modo servidor (`server`) le pide el tamaño nuevo al
                llamador. Con la `serverPagination` obsoleta no hay selector:
                su `page_size` es fijo. */}
            {!isServerPaginated && (
              <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                <span>Filas</span>
                <select
                  value={isServerMode ? server.pagination.pageSize : pagination.pageSize}
                  onChange={(e) =>
                    isServerMode
                      ? server.pagination.onPageSizeChange(Number(e.target.value))
                      : table.setPageSize(Number(e.target.value))
                  }
                  disabled={pagerBusy}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-zinc-900 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-sky-500/50 focus:border-sky-500"
                >
                  {(isServerMode
                    ? server.pagination.pageSizeOptions ?? PAGE_SIZE_OPTIONS
                    : PAGE_SIZE_OPTIONS
                  ).map((size) => (
                    <option
                      key={size}
                      value={size}
                      className="bg-white text-slate-900 dark:bg-zinc-900 dark:text-slate-100"
                    >
                      {size}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="flex items-center gap-2">
              <Button
                variant="secondary"
                size="icon"
                onClick={goToPreviousPage}
                disabled={!canPreviousPage || pagerBusy}
                className="border-slate-200 dark:border-white/10"
                aria-label="Página anterior"
              >
                <ArrowLeftIcon className="w-4 h-4" />
              </Button>
              <div className="flex items-center gap-2">
                {paginationItems.map((item, index) =>
                  item === "ellipsis" ? (
                    <span key={`ellipsis-${index}`} className="px-2 text-slate-400">
                      ...
                    </span>
                  ) : (
                    <Button
                      key={item}
                      variant={item === currentPage ? "primary" : "secondary"}
                      size="icon"
                      onClick={() => goToPage(item)}
                      disabled={pagerBusy}
                      className={`h-9 w-9 p-0 ${item === currentPage ? "" : "border-slate-200 dark:border-white/10"}`}
                      aria-current={item === currentPage ? "page" : undefined}
                      aria-label={`Ir a la página ${item}`}
                    >
                      {item}
                    </Button>
                  )
                )}
              </div>
              <Button
                variant="secondary"
                size="icon"
                onClick={goToNextPage}
                disabled={!canNextPage || pagerBusy}
                className="border-slate-200 dark:border-white/10"
                aria-label="Página siguiente"
              >
                <ChevronRightIcon className="w-4 h-4" />
              </Button>
            </div>
            </div>
          </div>
        </div>
      )}
    </div>
    </DataTableModeContext.Provider>
  );
}
