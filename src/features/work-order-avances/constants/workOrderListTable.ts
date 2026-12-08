import {
  booleanParam,
  csvEnumParam,
  defineServerTable,
  monthParam,
  positiveIdParam,
  type ServerTableDefinition,
} from "@/src/utils/serverTableParams";

/**
 * Listados de órdenes de bordado (OB), reflejante (OR) y corte de manga (OCM)
 * en MODO SERVIDOR (EC-1047, sobre EC-1046/EC-1063 del backend). Las tres
 * comparten casi todo el contrato; cada una declara aquí lo suyo
 * (`WorkOrderListConfig`) y de ahí salen su definición por pestaña, la
 * traducción URL → parámetros y los parámetros de su `resumen/`. Todo PURO.
 *
 * - **Pestaña** (`?tab=`, fuera de la definición): En curso / Terminadas
 *   reparten el mismo conjunto por estatus, así que filtros, búsqueda y orden
 *   se conservan al cambiar; la pestaña solo decide qué estatus se piden.
 * - **Estatus** del encabezado: uno de los de la pestaña vigente. Dentro de
 *   ella, el filtro manda; sin filtro se piden todos los de la pestaña.
 * - **Mes** (`?mes=AAAA-MM` en la URL) se traduce a `fecha_inicio_desde` /
 *   `fecha_inicio_hasta` (el día local de `fecha_inicio`, como el backend).
 * - **Fila ligera** (`ligero=true`): sin `detalles`, con `num_partidas` y el
 *   avance ya calculado. Va en TODA petición del listado (también al exportar).
 */

export const WORK_ORDER_TABS = ["curso", "terminadas"] as const;
export type WorkOrderTab = (typeof WORK_ORDER_TABS)[number];
export const WORK_ORDER_DEFAULT_TAB: WorkOrderTab = "curso";

/** Clave del mes en la URL; nunca se envía tal cual al backend. */
export const WORK_ORDER_MONTH_KEY = "mes";

export interface WorkOrderListConfig {
  /** Parámetro (y campo) de estatus del endpoint. */
  statusParam: "estatus_bordado" | "estatus_reflejante" | "estatus_corte";
  /** Estatus de cada pestaña, como texto (el filtro y la URL hablan texto). */
  tabStatuses: Record<WorkOrderTab, readonly string[]>;
  /** Campo del folio (y su nombre de `ordering`). */
  folioField: "folio_bordado" | "folio_reflejante" | "folio_ocm";
  /** OB y OR: filtro y orden por `cobertura`. OCM no tiene cobertura. */
  cobertura: boolean;
  /** OR y OCM: columna Operador (filtro `usuario_asignado`, orden `usuario_nombre`). */
  operador: boolean;
  /** OCM: columna Sucursal (filtro `sucursal`, orden `sucursal_nombre`). */
  sucursal: boolean;
  /** OB: columna Centro (orden `proveedor_nombre`). */
  proveedor: boolean;
}

/**
 * Nombres de `ordering` que acepta el backend para la configuración (lista
 * blanca de EC-1063). Una columna sin nombre aquí no ordena.
 */
export const workOrderOrderingFields = (config: WorkOrderListConfig): string[] => [
  config.folioField,
  "pedido_folio",
  "fecha_pedido",
  "fecha_vence",
  "cantidad_total",
  "avance",
  "fecha_inicio",
  config.statusParam,
  "observaciones",
  ...(config.sucursal ? ["sucursal_nombre"] : []),
  ...(config.cobertura ? ["cobertura"] : []),
  ...(config.operador ? ["usuario_nombre"] : []),
  ...(config.proveedor ? ["proveedor_nombre"] : []),
];

const tabDefinition = (config: WorkOrderListConfig, tab: WorkOrderTab) =>
  defineServerTable({
    filters: {
      [config.statusParam]: csvEnumParam(config.tabStatuses[tab]),
      [WORK_ORDER_MONTH_KEY]: monthParam,
      con_observaciones: booleanParam,
      ...(config.cobertura ? { cobertura: booleanParam } : {}),
      ...(config.operador ? { usuario_asignado: positiveIdParam } : {}),
      ...(config.sucursal ? { sucursal: positiveIdParam } : {}),
    },
    search: { param: "search" },
    // Sin `tiebreaker`: el backend ya agrega su desempate fijo (`-id`) y
    // rechaza con 400 cualquier `ordering` fuera de su lista blanca, `id`
    // incluido (EC-1063).
    ordering: {
      fields: workOrderOrderingFields(config),
      default: "-fecha_inicio",
    },
  });

/** Definición de cada pestaña: mismas claves, el estatus acotado a la pestaña. */
export const workOrderListTables = (
  config: WorkOrderListConfig,
): Record<WorkOrderTab, ServerTableDefinition> => ({
  curso: tabDefinition(config, "curso"),
  terminadas: tabDefinition(config, "terminadas"),
});

/** `AAAA-MM` → primer y último día del mes (`AAAA-MM-DD`). */
export const monthToDateRange = (month: string): { desde: string; hasta: string } => {
  const [year, monthNumber] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return { desde: `${month}-01`, hasta: `${month}-${String(lastDay).padStart(2, "0")}` };
};

/** Criterios de la URL (o de la tabla) con el mes ya traducido al rango del endpoint. */
const withMonthRange = (criteria: Readonly<Record<string, string | number>>) => {
  const { [WORK_ORDER_MONTH_KEY]: month, ...rest } = criteria;
  if (typeof month !== "string") return rest;
  const { desde, hasta } = monthToDateRange(month);
  return { ...rest, fecha_inicio_desde: desde, fecha_inicio_hasta: hasta };
};

/**
 * Petición del LISTADO: la de la tabla (criterios + paginación), con el mes
 * traducido, los estatus de la pestaña cuando el encabezado no filtra uno, y
 * la fila ligera.
 */
export const workOrderListRequest = (
  config: WorkOrderListConfig,
  tab: WorkOrderTab,
  request: Readonly<Record<string, string | number>>,
): Record<string, string | number> => ({
  ...withMonthRange(request),
  [config.statusParam]: request[config.statusParam] ?? config.tabStatuses[tab].join(","),
  ligero: "true",
});

/**
 * Parámetros del `resumen/`: los criterios de la tabla SIN estatus (es lo que
 * desglosa) ni orden (no lo acepta), con el mes traducido. Así las pestañas y
 * las tarjetas cuentan lo mismo que filtra la tabla.
 */
export const workOrderResumenParams = (
  config: WorkOrderListConfig,
  criteria: Readonly<Record<string, string>>,
): Record<string, string | number> => {
  const rest = Object.fromEntries(
    Object.entries(criteria).filter(([key]) => key !== config.statusParam && key !== "ordering"),
  );
  return withMonthRange(rest);
};
