import { SIN_MONEDA, SIN_VENDEDOR } from "@/src/features/quotes/interfaces/quote-list.interface";
import {
  normalizeQuoteSearch,
  quoteClienteParam,
} from "@/src/features/quotes/utils/quoteListParams";
import { monthToDateRange } from "@/src/features/work-order-avances/constants/workOrderListTable";
import {
  defineServerTable,
  enumParam,
  idOrNoneParam,
  monthParam,
  type ServerTableParam,
} from "@/src/utils/serverTableParams";

/**
 * Contrato del listado de cotizaciones de Mesa de Control en MODO SERVIDOR
 * (EC-1073) con `GET /ventas/mesa-control/` (nucleo-erp EC-1072/EC-1081). Todo
 * es PURO: lo leen la tabla (`useOperationsQuotesTable`), los encabezados y
 * las pruebas.
 *
 * La URL usa los nombres del endpoint salvo tres claves que solo viven en ella
 * y se traducen justo antes de pedir (`toOperationsQuotesApiParams`), como los
 * `rango_*` de pedidos:
 *
 * - `mes` (`AAAA-MM`) → `fecha_desde`/`fecha_hasta`: primer y último día de ese
 *   mes. El backend compara contra el día de `created_at` en la hora de México.
 * - `rango_piezas` → `piezas_min`/`piezas_max`.
 * - `rango_importe` → `importe_sin_iva_min`/`importe_sin_iva_max`. Solo con UNA
 *   moneda real elegida (`isSingleCurrency`): el backend compara el número sin
 *   mirar la moneda, y "Más de 100,000" mezclaría pesos con dólares.
 *
 * En los rangos el mínimo es inclusivo y el máximo exclusivo, como el backend.
 */

/** Los dos estatus del listado de Mesa: En revisión (2) y Cambios solicitados (5). */
export const OPERATIONS_QUOTE_ESTATUS_VALUES = ["2", "5"] as const;


/**
 * Largo máximo de un código de moneda: `Moneda.codigo_iso` es
 * `max_length=3`. Un código más largo, o con algo que no sea letra o dígito
 * ASCII, es inválido: el backend respondería 400.
 */
const MONEDA_CODIGO_MAX_LENGTH = 3;

/**
 * `?moneda=` → el código en mayúsculas, como lo da `opciones/` (`MXN`), o `sin_moneda`.
 * Uno bien formado que no está en el alcance trae `[]`, no un 400.
 */
export const monedaParam: ServerTableParam<string> = {
  // En mayúsculas: el backend compara el código exacto y `opciones/` lo manda
  // así (`MXN`); un `?moneda=mxn` escrito a mano no traería nada.
  parse: (raw) =>
    raw === SIN_MONEDA
      ? raw
      : raw.length <= MONEDA_CODIGO_MAX_LENGTH && /^[A-Za-z0-9]+$/.test(raw)
        ? raw.toUpperCase()
        : null,
  serialize: (value) => value,
};

/** ¿Hay UNA moneda real elegida (no "Sin moneda", no vacío)? */
export const isSingleCurrency = (moneda: string | null | undefined): boolean =>
  typeof moneda === "string" && moneda !== SIN_MONEDA && monedaParam.parse(moneda) !== null;

/** Opción de un filtro por rango y los parámetros del backend que le tocan. */
export interface OperationsQuoteRangeOption {
  value: string;
  label: string;
  params: Readonly<Record<string, string>>;
}

/** Piezas de la cotización (columna `piezas`). Mismos tramos que el filtro en memoria. */
export const PIEZAS_RANGE_OPTIONS: readonly OperationsQuoteRangeOption[] = [
  { value: "1-50", label: "1 a 50 piezas", params: { piezas_min: "1", piezas_max: "51" } },
  { value: "51-500", label: "51 a 500 piezas", params: { piezas_min: "51", piezas_max: "501" } },
  { value: "mas-500", label: "Más de 500 piezas", params: { piezas_min: "501" } },
];

/**
 * Importe sin IVA. Sin "$": la etiqueta no conoce la moneda; el filtro solo se
 * habilita con una elegida (ver el encabezado del archivo).
 */
export const IMPORTE_RANGE_OPTIONS: readonly OperationsQuoteRangeOption[] = [
  { value: "hasta-10k", label: "Hasta 10,000", params: { importe_sin_iva_max: "10000" } },
  {
    value: "10k-100k",
    label: "10,000 – 100,000",
    params: { importe_sin_iva_min: "10000", importe_sin_iva_max: "100000" },
  },
  { value: "mas-100k", label: "Más de 100,000", params: { importe_sin_iva_min: "100000" } },
];

/** Clave de la URL de cada rango → sus opciones. */
const RANGE_FILTERS: Readonly<Record<string, readonly OperationsQuoteRangeOption[]>> = {
  rango_piezas: PIEZAS_RANGE_OPTIONS,
  rango_importe: IMPORTE_RANGE_OPTIONS,
};

/** Clave del mes en la URL; nunca se envía tal cual al backend. */
const MONTH_KEY = "mes";
/** Clave del rango de importe en la URL. */
export const IMPORTE_RANGE_KEY = "rango_importe";

const rangeParam = (options: readonly OperationsQuoteRangeOption[]) =>
  enumParam(options.map((option) => option.value));

/** Un filtro que nunca es válido: su valor de la URL se trata como ausente. */
const neverParam: ServerTableParam<string> = {
  parse: () => null,
  serialize: (value) => value,
};

/**
 * Campos de `?ordering=` que ofrece la tabla, todos en la lista blanca del
 * backend. `importe_sin_iva` agrupa por moneda; `piezas`, `vendedor_nombre` y
 * `moneda_codigo` dejan los vacíos al final en los dos sentidos.
 */
export const OPERATIONS_QUOTE_ORDERING_FIELDS = [
  "id",
  "created_at",
  "cliente__razon_social",
  "piezas",
  "vendedor_nombre",
  "importe_sin_iva",
  "moneda_codigo",
] as const;

const filtersWith = (importeRange: ServerTableParam<string>) => ({
  estatus: enumParam(OPERATIONS_QUOTE_ESTATUS_VALUES),
  cliente: quoteClienteParam,
  vendedor: idOrNoneParam(SIN_VENDEDOR),
  moneda: monedaParam,
  [MONTH_KEY]: monthParam,
  rango_piezas: rangeParam(PIEZAS_RANGE_OPTIONS),
  [IMPORTE_RANGE_KEY]: importeRange,
});

const ORDERING = {
  fields: OPERATIONS_QUOTE_ORDERING_FIELDS,
  default: "-created_at",
  tiebreaker: "-id",
  // Sin orden elegido no se envía `ordering`: el del backend pone las
  // cotizaciones sin `created_at` al final, y `?ordering=-created_at` las
  // pondría primero (igual que Cotizaciones de Ventas).
  omitDefault: true,
} as const;

/** Con una moneda real elegida: todos los filtros. */
export const operationsQuotesTable = defineServerTable({
  filters: filtersWith(rangeParam(IMPORTE_RANGE_OPTIONS)),
  search: { param: "q", normalize: normalizeQuoteSearch },
  ordering: ORDERING,
});

/**
 * Sin una moneda real elegida: la misma definición con el rango de importe
 * siempre inválido. Así un `?rango_importe=` de la URL no se envía, no cuenta
 * como criterio y la URL canónica (`canonicalUrl` de `useServerTable`) lo
 * borra: no queda un filtro "fantasma" sin control que lo muestre.
 */
export const operationsQuotesTableWithoutAmountRange = defineServerTable({
  filters: filtersWith(neverParam),
  search: { param: "q", normalize: normalizeQuoteSearch },
  ordering: ORDERING,
});

/** La definición que rige según la moneda de la URL (texto crudo, sin validar). */
export const operationsQuotesDefinitionFor = (monedaRaw: string | null | undefined) =>
  isSingleCurrency(monedaRaw) ? operationsQuotesTable : operationsQuotesTableWithoutAmountRange;

/**
 * Parámetros de la tabla (criterios + paginación) → parámetros del endpoint:
 * el mes a su rango de fechas, cada `rango_*` a sus mínimos y máximos, y el
 * resto tal cual. El rango de importe se descarta sin una moneda real (la
 * definición ya lo evita; esto lo garantiza también para quien llame con
 * parámetros armados a mano). Una opción de rango desconocida se descarta.
 */
export const toOperationsQuotesApiParams = (
  params: Readonly<Record<string, string | number>>,
): Record<string, string | number> => {
  const singleCurrency = isSingleCurrency(
    typeof params.moneda === "string" ? params.moneda : undefined,
  );
  const apiParams: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(params)) {
    if (key === MONTH_KEY) {
      if (typeof value !== "string" || monthParam.parse(value) === null) continue;
      const { desde, hasta } = monthToDateRange(value);
      apiParams.fecha_desde = desde;
      apiParams.fecha_hasta = hasta;
      continue;
    }
    const options = RANGE_FILTERS[key];
    if (!options) {
      apiParams[key] = value;
      continue;
    }
    if (key === IMPORTE_RANGE_KEY && !singleCurrency) continue;
    const option = options.find((candidate) => candidate.value === String(value));
    if (option) Object.assign(apiParams, option.params);
  }
  return apiParams;
};
