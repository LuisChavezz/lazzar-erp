import {
  booleanFlagParam,
  booleanParam,
  csvEnumParam,
  defineServerTable,
  enumParam,
  monthParam,
  positiveIdParam,
  type ServerTableDefinition,
  type ServerTableFilterParams,
  type ServerTableParam,
} from "@/src/utils/serverTableParams";
import { PEDIDO_CLASIFICACIONES, PEDIDO_ESTATUS } from "../constants/pedidoStatus";

/**
 * Contrato de las listas de pedidos en MODO SERVIDOR con `GET /ventas/pedidos/`
 * (nucleo-erp #969, EC-782): Mesa de Control, Compras › Pedidos y Mis pedidos.
 * Todo es puro (sin React) para poder probarlo.
 *
 * Los filtros usan los nombres del endpoint, salvo los RANGOS (`rango_*`): un
 * filtro de encabezado escribe UNA clave, y un rango son dos parámetros del
 * backend (`piezas_min`/`piezas_max`, mínimo inclusivo y máximo exclusivo) o
 * `muestras`. La URL guarda la opción elegida (`?rango_piezas=51-500`) y
 * `toPedidoListApiParams` la traduce justo antes de pedir —en la lista, en los
 * indicadores y en la exportación—, así que nunca llega al backend una clave
 * que no conoce.
 */

/** Opción de un filtro por rango y los parámetros del backend que le tocan. */
export interface PedidoRangeOption {
  value: string;
  label: string;
  params: Readonly<Record<string, string>>;
}

/** Piezas (todas las tallas, muestras incluidas) y, en el mismo embudo, muestras. */
export const PIEZAS_RANGE_OPTIONS: readonly PedidoRangeOption[] = [
  { value: "1-50", label: "1 a 50 piezas", params: { piezas_max: "51" } },
  { value: "51-500", label: "51 a 500 piezas", params: { piezas_min: "51", piezas_max: "501" } },
  { value: "mas-500", label: "Más de 500 piezas", params: { piezas_min: "501" } },
  { value: "muestras-con", label: "Con muestras", params: { muestras: "con" } },
  { value: "muestras-solo", label: "Solo muestras", params: { muestras: "solo" } },
  { value: "muestras-sin", label: "Sin muestras", params: { muestras: "sin" } },
];

/** Importe sin IVA de Mesa de Control (`subtotal`). Sin símbolo: la fila no trae el código. */
export const SUBTOTAL_RANGE_OPTIONS: readonly PedidoRangeOption[] = [
  { value: "hasta-10k", label: "Hasta 10,000", params: { subtotal_max: "10000" } },
  {
    value: "10k-100k",
    label: "10,000 – 100,000",
    params: { subtotal_min: "10000", subtotal_max: "100000" },
  },
  { value: "mas-100k", label: "Más de 100,000", params: { subtotal_min: "100000" } },
];

/**
 * Total de Compras › Pedidos (`gran_total`). "Sin importe" es `< 0.01`: los
 * importes llevan dos decimales, así que es lo mismo que "0.00".
 */
export const GRAN_TOTAL_RANGE_OPTIONS: readonly PedidoRangeOption[] = [
  { value: "cero", label: "Sin importe (0.00)", params: { gran_total_max: "0.01" } },
  {
    value: "hasta-10k",
    label: "Hasta 10,000",
    params: { gran_total_min: "0.01", gran_total_max: "10000" },
  },
  {
    value: "10k-100k",
    label: "10,000 – 100,000",
    params: { gran_total_min: "10000", gran_total_max: "100000" },
  },
  { value: "mas-100k", label: "Más de 100,000", params: { gran_total_min: "100000" } },
];

/** Clave de la URL de cada rango → sus opciones. */
const RANGE_FILTERS: Readonly<Record<string, readonly PedidoRangeOption[]>> = {
  rango_piezas: PIEZAS_RANGE_OPTIONS,
  rango_subtotal: SUBTOTAL_RANGE_OPTIONS,
  rango_gran_total: GRAN_TOTAL_RANGE_OPTIONS,
};

const rangeParam = (options: readonly PedidoRangeOption[]) =>
  enumParam(options.map((option) => option.value));

/** "AAAA-MM" de `fecha_confirmacion`, o `"sin_confirmar"`. */
export const SIN_CONFIRMAR = "sin_confirmar";
const mesConfirmacionParam: ServerTableParam<string> = {
  parse: (raw) => (raw === SIN_CONFIRMAR ? raw : monthParam.parse(raw)),
  serialize: (value) => value,
};

/** `?confirmado=`: según `fecha_confirmacion` (no el booleano `por_confirmar`). */
const confirmadoParam = enumParam(["true", "false"]);

/** Los cinco estatus de `Pedido` como viajan en `?estatus=` (CSV). */
export const PEDIDO_ESTATUS_VALUES = Object.values(PEDIDO_ESTATUS).map(String);

/**
 * Opción VIRTUAL «Sin clasificación» del filtro de clasificación (solo Mis
 * pedidos): `?clasificacion=sin_clasificar` en la URL. El backend no la acepta
 * en `clasificacion` (un valor que no es código da 400): se cambia por
 * `sin_clasificar=true` y no se envía `clasificacion`
 * (`SALES_VIRTUAL_FILTER_VALUES`).
 */
export const SIN_CLASIFICACION = "sin_clasificar";

/**
 * Valores VIRTUALES de un filtro: clave de la URL → valor → los parámetros del
 * backend que lo sustituyen (la clave original no se envía). A diferencia de
 * los rangos (`RANGE_FILTERS`, comunes a todas las listas), son de UNA lista:
 * cada una pasa los suyos a `toPedidoListApiParams`, y quien no pasa ninguno
 * envía sus filtros tal cual aunque su códec llegara a aceptar el valor.
 */
export type PedidoVirtualFilterValues = Readonly<
  Record<string, Readonly<Record<string, Readonly<Record<string, string>>>>>
>;

/** Los de Mis pedidos (`salesPedidosTable`). */
export const SALES_VIRTUAL_FILTER_VALUES: PedidoVirtualFilterValues = {
  clasificacion: { [SIN_CLASIFICACION]: { sin_clasificar: "true" } },
};

const NO_VIRTUAL_FILTER_VALUES: PedidoVirtualFilterValues = {};

const clasificacionCsvParam = csvEnumParam(PEDIDO_CLASIFICACIONES);

/**
 * Clasificación de Mis pedidos: los códigos (CSV, como Mesa de Control) o la
 * opción virtual `SIN_CLASIFICACION`, nunca mezclados (el backend combinaría
 * `sin_clasificar` y `clasificacion` con AND y no quedaría nada). El valor se
 * normaliza con el mismo orden que `csvEnumParam`.
 */
const clasificacionOrSinParam: ServerTableParam<string> = {
  parse: (raw) => {
    if (raw === SIN_CLASIFICACION) return raw;
    const codes = clasificacionCsvParam.parse(raw);
    return codes ? clasificacionCsvParam.serialize(codes) : null;
  },
  serialize: (value) => value,
};

/**
 * Parámetros de la tabla → parámetros del endpoint: cada `rango_*` se
 * sustituye por los suyos, cada valor virtual de `virtualValues` (solo los de
 * la lista que llama, p. ej. `SALES_VIRTUAL_FILTER_VALUES`) por los suyos y el
 * resto pasa igual. Una opción de rango que no
 * existe se descarta (su codec ya no la deja llegar aquí).
 */
export const toPedidoListApiParams = <T extends string | number>(
  params: Readonly<Record<string, T>>,
  virtualValues: PedidoVirtualFilterValues = NO_VIRTUAL_FILTER_VALUES,
): Record<string, T | string> => {
  const apiParams: Record<string, T | string> = {};
  for (const [key, value] of Object.entries(params)) {
    const virtual = virtualValues[key]?.[String(value)];
    if (virtual) {
      Object.assign(apiParams, virtual);
      continue;
    }
    const options = RANGE_FILTERS[key];
    if (!options) {
      apiParams[key] = value;
      continue;
    }
    const option = options.find((candidate) => candidate.value === String(value));
    if (option) Object.assign(apiParams, option.params);
  }
  return apiParams;
};

/**
 * Criterios para los indicadores (`kpis-mesa/`): los de la tabla traducidos y
 * SIN `ordering`, que no cambia los conteos y solo partiría la caché.
 */
export const toPedidoKpisApiParams = (
  criteria: Readonly<Record<string, string>>,
): Record<string, string> => {
  const rest = Object.fromEntries(Object.entries(criteria).filter(([key]) => key !== "ordering"));
  return toPedidoListApiParams(rest) as Record<string, string>;
};

/** Filtros de la URL que son rangos de importe. */
const AMOUNT_FILTER_KEYS = ["rango_subtotal", "rango_gran_total"];
/** Campos de `ordering` que son importes. */
const AMOUNT_SORT_FIELDS = ["subtotal", "gran_total"];

const sinImportes = new WeakMap<ServerTableDefinition, ServerTableDefinition>();

/**
 * La misma definición SIN los rangos de importe ni el orden por importe, para
 * quien no ve importes de pedidos (EC-784): el backend ignora en silencio esos
 * parámetros para él, así que con la definición completa la URL, el estado
 * ("filtros activos") y los indicadores dirían que aplican cuando no. Con esta,
 * un `rango_*` o un `ordering=subtotal` de la URL se trata como ausente: no se
 * envía y no cuenta como criterio. Misma referencia en cada llamada (la cachea
 * por definición), para no cambiar de identidad entre renders.
 */
export const withoutAmountCriteria = <P extends ServerTableFilterParams>(
  definition: ServerTableDefinition<P>,
): ServerTableDefinition<P> => {
  const cached = sinImportes.get(definition);
  if (cached) return cached as ServerTableDefinition<P>;
  const filters = Object.fromEntries(
    Object.entries(definition.filters).filter(([key]) => !AMOUNT_FILTER_KEYS.includes(key)),
  ) as P;
  const stripped: ServerTableDefinition<P> = {
    ...definition,
    filters,
    ...(definition.ordering
      ? {
          ordering: {
            ...definition.ordering,
            fields: definition.ordering.fields.filter((field) => !AMOUNT_SORT_FIELDS.includes(field)),
          },
        }
      : {}),
  };
  sinImportes.set(definition, stripped);
  return stripped;
};

/**
 * ¿Se muestran y se envían los importes? SOLO con `puede_ver_importes`
 * confirmado en `true`. Con `false`, o mientras no se sabe (cargando o tras un
 * fallo), la columna de importe no se monta y sus criterios no se envían: la
 * misma respuesta decide las dos cosas, para que un rango u orden por importe
 * de la URL nunca filtre u ordene sin un control visible (EC-1049).
 */
export const amountsVisible = (puedeVerImportes: boolean | undefined): boolean =>
  puedeVerImportes === true;

/**
 * La definición que se usa según `puede_ver_importes`: completa solo si
 * `amountsVisible`; si no, sin los criterios de importe (`withoutAmountCriteria`).
 */
export const definitionForAmounts = <P extends ServerTableFilterParams>(
  definition: ServerTableDefinition<P>,
  puedeVerImportes: boolean | undefined,
): ServerTableDefinition<P> =>
  amountsVisible(puedeVerImportes) ? definition : withoutAmountCriteria(definition);

// ─── Moneda obligatoria para los criterios de importe (EC-1145) ──────────────

/**
 * Clave del filtro de moneda en la URL y en el endpoint: el ID de la moneda
 * (`value` de `opciones/`), no su código como en las cotizaciones.
 */
export const CURRENCY_FILTER_KEY = "moneda";

/** Motivo del rango de importe deshabilitado. */
export const AMOUNT_RANGE_DISABLED_HINT =
  "Elige una moneda en la columna Moneda para filtrar por importe";
/** Motivo del orden por importe deshabilitado. */
export const AMOUNT_SORT_DISABLED_HINT =
  "Elige una moneda en la columna Moneda para ordenar por importe";

/** ¿`moneda` (texto crudo de la URL) es un id de moneda válido? */
export const hasCurrencySelected = (moneda: string | number | null | undefined): boolean =>
  moneda !== null && moneda !== undefined && positiveIdParam.parse(String(moneda)) !== null;

/** Un filtro que nunca es válido: su valor de la URL se trata como ausente. */
const neverParam: ServerTableParam<string> = {
  parse: () => null,
  serialize: (value) => value,
};

const sinMoneda = new WeakMap<ServerTableDefinition, ServerTableDefinition>();

/**
 * La misma definición mientras NO hay moneda elegida: el rango de importe
 * siempre inválido y el orden por importe deshabilitado con su motivo. El
 * backend compara y ordena el número sin mirar la moneda, así que sin acotar a
 * una mezclaría pesos con dólares.
 *
 * A diferencia de `withoutAmountCriteria`, conserva las claves de los rangos:
 * la columna sigue montada (con su control deshabilitado) y la URL canónica
 * borra un `rango_*` huérfano. Misma referencia en cada llamada.
 */
const withoutCurrencyCriteria = <P extends ServerTableFilterParams>(
  definition: ServerTableDefinition<P>,
): ServerTableDefinition<P> => {
  const cached = sinMoneda.get(definition);
  if (cached) return cached as ServerTableDefinition<P>;
  const filters = Object.fromEntries(
    Object.entries(definition.filters).map(([key, param]) => [
      key,
      AMOUNT_FILTER_KEYS.includes(key) ? neverParam : param,
    ]),
  ) as P;
  const { ordering } = definition;
  const gated: ServerTableDefinition<P> = {
    ...definition,
    filters,
    ...(ordering
      ? {
          ordering: {
            ...ordering,
            fields: ordering.fields.filter((field) => !AMOUNT_SORT_FIELDS.includes(field)),
            disabledReasons: Object.fromEntries(
              ordering.fields
                .filter((field) => AMOUNT_SORT_FIELDS.includes(field))
                .map((field) => [field, AMOUNT_SORT_DISABLED_HINT]),
            ),
          },
        }
      : {}),
  };
  sinMoneda.set(definition, gated);
  return gated;
};

/**
 * `definitionForAmounts` más la regla de moneda: con permiso de importes, el
 * rango y el orden por importe exigen una moneda elegida. Es OPT-IN: la usan
 * Mesa › Pedidos, Compras › Pedidos (`requireCurrency` de `usePedidosTable`) y
 * Pedidos programados; Mis pedidos se queda con `definitionForAmounts`.
 *
 * `canonicalUrl` es la opción de `useServerTable`. `undefined` mientras no se
 * sabe si el usuario ve importes: hasta entonces los criterios de importe no se
 * envían, pero tampoco se borran, o un enlace guardado con un orden válido lo
 * perdería antes de que llegue el permiso.
 */
export const currencyGatedTable = <P extends ServerTableFilterParams>(
  definition: ServerTableDefinition<P>,
  puedeVerImportes: boolean | undefined,
  moneda: string | null | undefined,
): {
  definition: ServerTableDefinition<P>;
  canonicalUrl: { foreignKeys: readonly string[] } | undefined;
} => {
  const allowed = definitionForAmounts(definition, puedeVerImportes);
  return {
    definition:
      amountsVisible(puedeVerImportes) && !hasCurrencySelected(moneda)
        ? withoutCurrencyCriteria(allowed)
        : allowed,
    canonicalUrl:
      puedeVerImportes === undefined
        ? undefined
        : // Sin permiso la definición no conoce los rangos: se quitan aparte.
          { foreignKeys: puedeVerImportes ? [] : AMOUNT_FILTER_KEYS },
  };
};

/**
 * Parámetros de la tabla sin rango ni orden por importe si no llevan una
 * moneda válida. La definición ya lo evita; esto lo garantiza también cuando
 * los parámetros se arman con la URL del momento (la exportación, justo después
 * de quitar la moneda). Va ANTES de traducir los `rango_*`.
 */
export const dropAmountsWithoutCurrency = <T extends string | number>(
  params: Readonly<Record<string, T>>,
): Record<string, T> => {
  if (hasCurrencySelected(params[CURRENCY_FILTER_KEY])) return { ...params };
  return Object.fromEntries(
    Object.entries(params).filter(([key, value]) => {
      if (key === CURRENCY_FILTER_KEY || AMOUNT_FILTER_KEYS.includes(key)) return false;
      if (key !== "ordering") return true;
      const fields = String(value).split(",").map((field) => field.replace(/^-/, ""));
      return !fields.some((field) => AMOUNT_SORT_FIELDS.includes(field));
    }),
  );
};

// Ordenar por estos campos existe en el backend (`ordering`) y coincide con lo
// que pinta la celda (anotaciones de `PedidoListSerializer`). "Programado" NO:
// la celda suma las parcialidades válidas (enteras positivas) y el backend
// `piezas_programadas` suma cualquier cantidad numérica, sin devolverla.
const SORT_DEFAULT = "-created_at";
const SORT_TIEBREAKER = "-id";

/** Mesa de Control (`/operations/orders`). */
export const mesaPedidosTable = defineServerTable({
  filters: {
    confirmado: confirmadoParam,
    cliente: positiveIdParam,
    vendedor: positiveIdParam,
    mes: monthParam,
    clasificacion: csvEnumParam(PEDIDO_CLASIFICACIONES),
    rango_piezas: rangeParam(PIEZAS_RANGE_OPTIONS),
    rango_subtotal: rangeParam(SUBTOTAL_RANGE_OPTIONS),
    moneda: positiveIdParam,
    // Retención de Mesa de Control (nucleo-erp#1352): con sus dos valores.
    retenido: booleanParam,
    // Programados sin picking vivo: solo encendido (ver `SIN_SURTIR_FILTER_OPTIONS`).
    sin_surtir: booleanFlagParam,
  },
  search: { param: "q" },
  ordering: {
    fields: [
      "folio",
      "cliente_razon_social",
      "piezas",
      "piezas_surtidas",
      "vendedor_nombre",
      "created_at",
      "clasificacion",
      "subtotal",
    ],
    default: SORT_DEFAULT,
    tiebreaker: SORT_TIEBREAKER,
  },
});

/** Compras › Pedidos (`/procurement/orders`). */
export const procurementPedidosTable = defineServerTable({
  filters: {
    estatus: csvEnumParam(PEDIDO_ESTATUS_VALUES),
    cliente: positiveIdParam,
    mes: monthParam,
    mes_confirmacion: mesConfirmacionParam,
    rango_gran_total: rangeParam(GRAN_TOTAL_RANGE_OPTIONS),
    moneda: positiveIdParam,
  },
  search: { param: "q" },
  ordering: {
    fields: ["folio", "cliente_razon_social", "created_at", "fecha_confirmacion", "gran_total"],
    default: SORT_DEFAULT,
    tiebreaker: SORT_TIEBREAKER,
  },
});

/**
 * Mis pedidos (`/sales/orders`): la búsqueda por fecha de la tabla en memoria
 * se sustituye por el filtro `mes` (el `q` del backend no busca en fechas).
 * `estatus` incluye «Cancelado» (`5`): es la única forma de ver los
 * cancelados, que la vista por defecto no trae (el backend solo los devuelve
 * con `estatus=5` explícito). La clasificación admite «Sin clasificación»
 * (`SIN_CLASIFICACION`).
 */
export const salesPedidosTable = defineServerTable({
  filters: {
    estatus: csvEnumParam(PEDIDO_ESTATUS_VALUES),
    confirmado: confirmadoParam,
    mes: monthParam,
    clasificacion: clasificacionOrSinParam,
  },
  search: { param: "q" },
  ordering: {
    fields: [
      "folio",
      "estatus",
      "cliente_razon_social",
      "piezas",
      "vendedor_nombre",
      "created_at",
      "fecha_confirmacion",
      "clasificacion",
      "subtotal",
    ],
    default: SORT_DEFAULT,
    tiebreaker: SORT_TIEBREAKER,
  },
});
