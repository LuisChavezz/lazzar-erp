import {
  booleanParam,
  dateParam,
  defineServerTable,
  enumParam,
  idOrNoneParam,
  positiveIdParam,
} from "@/src/utils/serverTableParams";
import { SIN_PEDIDO, SIN_PROVEEDOR } from "@/src/features/receipts/constants/receiptsTables";
import type { ReceiptTipoOrigen } from "@/src/features/receipts/interfaces/receipt.interface";
import type { QualityEstado } from "../interfaces/quality-inspection.interface";

/**
 * Pestañas de Calidad (`/wms/quality-inspections`, EC-995). La activa va en
 * `?tab=` ("Por inspeccionar" cuando falta). "Por inspeccionar" es el
 * onboarding, en memoria; "Inspeccionadas", una tabla en MODO SERVIDOR que solo
 * se consulta con su pestaña abierta. Es la única tabla con estado en la URL:
 * sus parámetros no llevan prefijo.
 */
export const QUALITY_TABS = ["pendientes", "inspeccionadas"] as const;
export type QualityTab = (typeof QUALITY_TABS)[number];
export const QUALITY_TAB_PARAM = "tab";
export const QUALITY_DEFAULT_TAB: QualityTab = "pendientes";

export const parseQualityTab = (value: string | null): QualityTab =>
  (QUALITY_TABS as readonly string[]).includes(value ?? "") ? (value as QualityTab) : QUALITY_DEFAULT_TAB;

const ESTADOS = [
  "pendiente",
  "aprobada",
  "rechazada",
  "aprobada_condicion",
  "anulada",
] as const satisfies readonly QualityEstado[];

/** El de la fila: una OP recibida con SM es `OP`. */
const TIPOS_ORIGEN = ["OC", "OP", "SM"] as const satisfies readonly ReceiptTipoOrigen[];

/**
 * "Inspeccionadas" sobre `GET /compras/calidad-inspecciones/` (nucleo-erp#1559,
 * EC-1018). Los filtros van con su mismo nombre, salvo las opciones "sin …" de
 * `pedido` y `proveedor` (`pedidoProveedorApiParams`).
 *
 * - `search`: folio de la recepción, OC, OP, SM o cualquier pedido ligado,
 *   proveedor e inspector. Entre comillas busca la frase completa.
 * - El orden por defecto es el del backend. `piezas_aprobadas` vale 0 en las
 *   anuladas, como la columna.
 */
export const qualityInspectionsTable = defineServerTable({
  filters: {
    fecha_desde: dateParam,
    fecha_hasta: dateParam,
    pedido: idOrNoneParam(SIN_PEDIDO),
    tipo_origen: enumParam(TIPOS_ORIGEN),
    proveedor: idOrNoneParam(SIN_PROVEEDOR),
    estado: enumParam(ESTADOS),
    con_rechazos: booleanParam,
    inspector: positiveIdParam,
  },
  dateRanges: [{ from: "fecha_desde", to: "fecha_hasta" }],
  search: { param: "search" },
  ordering: {
    fields: [
      "fecha",
      "estado",
      "recepcion_folio",
      "pedido_folio",
      "origen_folio",
      "proveedor_nombre",
      "inspector_nombre",
      "piezas_aprobadas",
      "piezas_rechazadas",
    ],
    default: "-fecha",
    tiebreaker: "-id",
  },
});

/**
 * Llaves bajo `["quality-inspections"]`, el prefijo que invalidan la
 * cancelación de una recepción y las devoluciones a proveedor (también cubre su
 * selector, `["quality-inspections", "devolucion-pendiente"]`).
 */
export const QUALITY_INSPECTIONS_KEY = ["quality-inspections"] as const;
/** La de `useServerTable`. */
export const QUALITY_INSPECTIONS_LIST_KEY = [...QUALITY_INSPECTIONS_KEY, "list"] as const;
export const QUALITY_INSPECTIONS_FILTROS_KEY = [...QUALITY_INSPECTIONS_KEY, "filtros"] as const;
export const QUALITY_INSPECTIONS_RESUMEN_KEY = [...QUALITY_INSPECTIONS_KEY, "resumen"] as const;
