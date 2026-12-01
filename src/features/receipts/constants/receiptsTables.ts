import {
  booleanParam,
  dateParam,
  defineServerTable,
  enumParam,
  positiveIdParam,
  type ServerTableDefinition,
  type ServerTableParam,
} from "@/src/utils/serverTableParams";

/**
 * Pestañas de Recepciones de WMS (`/wms/receipts`, EC-991), las tres en MODO
 * SERVIDOR sobre `GET /compras/recepciones/` (nucleo-erp#1535, EC-1017).
 *
 * La pestaña activa va en `?tab=` (sin prefijo; "Pendientes" cuando falta).
 * Cada tabla lleva su `urlPrefix`, así que su búsqueda, página y filtros no
 * pasan a las otras: `?pe_search=…` es de Pendientes, `co_` de Completas y
 * `ca_` de Canceladas.
 */
export const RECEIPT_TABS = ["pendientes", "completas", "canceladas"] as const;
export type ReceiptTab = (typeof RECEIPT_TABS)[number];
export const RECEIPT_TAB_PARAM = "tab";
export const RECEIPT_DEFAULT_TAB: ReceiptTab = "pendientes";

export const parseReceiptTab = (value: string | null): ReceiptTab =>
  (RECEIPT_TABS as readonly string[]).includes(value ?? "") ? (value as ReceiptTab) : RECEIPT_DEFAULT_TAB;

/**
 * Estatus de cada pestaña, los mismos que cuenta `resumen/`: 1 Borrador,
 * 3 Parcial y 4 En calidad siguen en proceso; 2 Recibida y 5 Cerrada ya están
 * hechas; 6 Cancelada.
 */
export const RECEIPT_TAB_ESTATUS = {
  pendientes: ["1", "3", "4"],
  completas: ["2", "5"],
  canceladas: ["6"],
} as const satisfies Record<ReceiptTab, readonly string[]>;

/** Valor de `pedido` y `proveedor` en la URL para las recepciones que no tienen. */
export const SIN_PEDIDO = "sin_pedido";
export const SIN_PROVEEDOR = "sin_proveedor";

/** Un id, o la opción "sin …" (que `receiptsApiParams` traduce a `con_…=false`). */
const idOrNoneParam = <const T extends string>(none: T): ServerTableParam<number | T> => ({
  parse: (raw) => (raw === none ? none : positiveIdParam.parse(raw)),
  serialize: (value) => String(value),
});

/**
 * Filtros comunes a las tres pestañas. Van al endpoint con su mismo nombre,
 * salvo las opciones "sin …" de `pedido` y `proveedor`. `tipo_origen=SM`
 * también trae las OP que regresaron de maquila, que además salen en `OP`.
 */
const COMMON_FILTERS = {
  pedido: idOrNoneParam(SIN_PEDIDO),
  tipo_origen: enumParam(["OC", "OP", "SM"]),
  proveedor: idOrNoneParam(SIN_PROVEEDOR),
  con_rechazos: booleanParam,
  fecha_desde: dateParam,
  fecha_hasta: dateParam,
};

/**
 * `search`: folio de la recepción, OC, OP, SM o cualquier pedido ligado,
 * proveedor, remisión y factura. El orden por defecto es el del backend.
 */
const COMMON = {
  dateRanges: [{ from: "fecha_desde", to: "fecha_hasta" }],
  search: { param: "search" },
  ordering: {
    fields: ["folio", "fecha_recepcion", "tipo_origen", "proveedor__nombre"],
    default: "-fecha_recepcion",
    tiebreaker: "-id",
  },
} as const;

/** Definición de cada pestaña. Canceladas no filtra por estatus: todas son 6. */
export const RECEIPT_TABLES: Record<ReceiptTab, ServerTableDefinition> = {
  pendientes: defineServerTable({
    ...COMMON,
    filters: { ...COMMON_FILTERS, estatus: enumParam(RECEIPT_TAB_ESTATUS.pendientes) },
    urlPrefix: "pe_",
  }),
  completas: defineServerTable({
    ...COMMON,
    filters: { ...COMMON_FILTERS, estatus: enumParam(RECEIPT_TAB_ESTATUS.completas) },
    urlPrefix: "co_",
  }),
  canceladas: defineServerTable({ ...COMMON, filters: COMMON_FILTERS, urlPrefix: "ca_" }),
};

/**
 * Llaves bajo `["receipts"]`: invalidar ese prefijo (alta, cancelación,
 * inspección, reversa) refresca la pestaña abierta, los contadores y las
 * opciones, y deja viejo lo demás (también el regreso de maquila,
 * `["receipts", "salida-maquila-regreso", …]`).
 */
export const RECEIPTS_KEY = ["receipts"] as const;
export const receiptsTabKey = (tab: ReceiptTab) => [...RECEIPTS_KEY, tab] as const;
export const RECEIPTS_RESUMEN_KEY = [...RECEIPTS_KEY, "resumen"] as const;
export const RECEIPTS_FILTROS_KEY = [...RECEIPTS_KEY, "filtros"] as const;
