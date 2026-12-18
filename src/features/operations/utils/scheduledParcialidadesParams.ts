import {
  csvEnumParam,
  defineServerTable,
  enumParam,
  monthParam,
  positiveIdParam,
  type ServerTableParam,
} from "@/src/utils/serverTableParams";
import { PEDIDO_CLASIFICACIONES } from "@/src/features/orders/constants/pedidoStatus";
import { PEDIDO_PROGRAMACION_DESTINOS } from "@/src/features/orders/constants/pedidoProgramacion";
import {
  currencyGatedTable,
  dropAmountsWithoutCurrency,
  SUBTOTAL_RANGE_OPTIONS,
  type PedidoRangeOption,
} from "@/src/features/orders/utils/pedidoListParams";

/**
 * Contrato de "Pedidos programados" en MODO SERVIDOR con
 * `GET /ventas/pedidos/parcialidades/` (nucleo-erp#1751, EC-1048). Todo es puro
 * (sin React) para poder probarlo.
 *
 * El endpoint responde 400 a CUALQUIER parámetro fuera de su lista blanca, así
 * que lo que sale de aquí son solo nombres del endpoint: los filtros usan su
 * nombre, salvo los RANGOS (`rango_cantidad`, `rango_subtotal`), que en la URL
 * guardan la opción elegida y `toScheduledParcialidadesApiParams` traduce a
 * `cantidad_*` / `subtotal_*` justo antes de pedir. Sin desempate propio: el
 * backend siempre desempata con `-created_at, -pedido_id, indice` y un `-id`
 * no está en su lista de orden.
 */

/** Mes sin fecha (`mes_entrega`, `mes_programacion`): las filas cuyo dato es NULL. */
export const SIN_FECHA = "sin_fecha";

/** "AAAA-MM" o `"sin_fecha"`. */
const monthOrSinFechaParam: ServerTableParam<string> = {
  parse: (raw) => (raw === SIN_FECHA ? raw : monthParam.parse(raw)),
  serialize: (value) => value,
};

/** Piezas de la parcialidad: mínimo inclusivo, máximo exclusivo (`cantidad_min/max`). */
export const CANTIDAD_RANGE_OPTIONS: readonly PedidoRangeOption[] = [
  { value: "1-50", label: "1 a 50 piezas", params: { cantidad_max: "51" } },
  { value: "51-500", label: "51 a 500 piezas", params: { cantidad_min: "51", cantidad_max: "501" } },
  { value: "mas-500", label: "Más de 500 piezas", params: { cantidad_min: "501" } },
];

/**
 * Clave de la URL de cada rango → sus opciones. `rango_subtotal` se llama igual
 * que en las listas de pedidos para que `withoutAmountCriteria` lo quite a
 * quien no ve importes.
 */
const RANGE_FILTERS: Readonly<Record<string, readonly PedidoRangeOption[]>> = {
  rango_cantidad: CANTIDAD_RANGE_OPTIONS,
  rango_subtotal: SUBTOTAL_RANGE_OPTIONS,
};

const rangeParam = (options: readonly PedidoRangeOption[]) =>
  enumParam(options.map((option) => option.value));

export const PARCIALIDADES_VALUES = ["unica", "varias"] as const;
export const COMENTARIOS_VALUES = ["con", "sin"] as const;

export const scheduledParcialidadesTable = defineServerTable({
  filters: {
    cliente: positiveIdParam,
    clasificacion: csvEnumParam(PEDIDO_CLASIFICACIONES),
    mes: monthParam,
    mes_entrega: monthOrSinFechaParam,
    mes_programacion: monthOrSinFechaParam,
    destino: csvEnumParam(PEDIDO_PROGRAMACION_DESTINOS),
    parcialidades: enumParam(PARCIALIDADES_VALUES),
    comentarios: enumParam(COMENTARIOS_VALUES),
    rango_cantidad: rangeParam(CANTIDAD_RANGE_OPTIONS),
    rango_subtotal: rangeParam(SUBTOTAL_RANGE_OPTIONS),
    moneda: positiveIdParam,
  },
  search: { param: "search" },
  ordering: {
    fields: [
      "folio",
      "destino",
      "cantidad",
      "cliente",
      "entrega",
      "clasificacion",
      "programacion",
      "created_at",
      "subtotal",
    ],
    default: "-created_at",
  },
});

/**
 * La definición y la limpieza de la URL según `puede_ver_importes` y la moneda
 * de la URL. El rango y el orden por importe rigen SOLO con `true` y una moneda
 * elegida (EC-1145). Con `false` o `undefined` (aún no se sabe, o `opciones/`
 * falló) se tratan como ausentes: sin la columna de importe montada no deben
 * filtrar ni ordenar a escondidas. Misma regla que Mesa y Compras
 * (`currencyGatedTable`).
 */
export const scheduledParcialidadesGate = (
  puedeVerImportes: boolean | undefined,
  moneda: string | null | undefined,
) => currencyGatedTable(scheduledParcialidadesTable, puedeVerImportes, moneda);

/**
 * Parámetros de la tabla → parámetros del endpoint: cada `rango_*` se sustituye
 * por sus `*_min` / `*_max` y el resto pasa igual (paginación, orden, búsqueda y
 * filtros ya usan los nombres del endpoint). Una opción de rango que no existe
 * se descarta (su codec ya no la deja llegar aquí), igual que los criterios de
 * importe sin moneda (`dropAmountsWithoutCurrency`).
 */
export const toScheduledParcialidadesApiParams = <T extends string | number>(
  params: Readonly<Record<string, T>>,
): Record<string, T | string> => {
  const apiParams: Record<string, T | string> = {};
  for (const [key, value] of Object.entries(dropAmountsWithoutCurrency(params))) {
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
