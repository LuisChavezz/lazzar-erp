import {
  defineServerTable,
  enumParam,
  positiveIdParam,
  type ServerTableFilterValues,
} from "@/src/utils/serverTableParams";
import type { SalidaMaquilaEstatus } from "../interfaces/salida-maquila.interface";
import { SALIDA_MAQUILA_ORIGEN_VALUES } from "./salidaMaquilaOrigen";

/**
 * Salidas a maquila en MODO SERVIDOR (EC-1047, sobre EC-1046/EC-1063), con los
 * nombres de parámetro del backend (`GET /produccion/salidas-maquila/`). Todo
 * PURO.
 *
 * - **Filtros**: `origen` (OP/OB/OR, EC-911), la OP concreta y el maquilero o
 *   bordador, en la barra de arriba. Sin `ob` ni `orden_r`: nada enlaza al listado con ellos
 *   y sus catálogos piden `R-PRODUCCION-OB`/`-OR`, que quien ve SM puede no
 *   tener; las SM de una OB u OR se ven en su detalle.
 * - **Pestaña** (`?tab=`; "En maquila" sin parámetro): un solo `estatus`.
 * - **Orden**: la lista blanca del backend. `total` solo con
 *   `R-PRODUCCION-COSTOS` (sin él, el backend responde 400): hay una definición
 *   con y otra sin. Sin orden elegido no se envía `ordering` y rige `-id`.
 * - **Conteos**: `resumen/` con los criterios salvo estatus y orden.
 */

export const SALIDA_MAQUILA_TABS = ["maquila", "recibidas", "canceladas"] as const;
export type SalidaMaquilaTab = (typeof SALIDA_MAQUILA_TABS)[number];
export const SALIDA_MAQUILA_DEFAULT_TAB: SalidaMaquilaTab = "maquila";

export const SALIDA_MAQUILA_TAB_ESTATUS: Record<SalidaMaquilaTab, SalidaMaquilaEstatus> = {
  maquila: "ENVIADA",
  recibidas: "RECIBIDA",
  canceladas: "CANCELADA",
};

const FILTERS = {
  origen: enumParam(SALIDA_MAQUILA_ORIGEN_VALUES),
  op: positiveIdParam,
  centro_confeccion: positiveIdParam,
};

/** Lista blanca de `ordering` (EC-1063) sin el importe. */
export const SALIDA_MAQUILA_ORDERING_FIELDS = [
  "folio",
  "origen",
  "centro_confeccion_nombre",
  "fecha_envio",
  "fecha_compromiso",
  "total_piezas",
  "recepcion_folio",
] as const;

const tableWith = (fields: readonly string[]) =>
  defineServerTable({
    filters: FILTERS,
    search: { param: "search" },
    ordering: { fields, default: "-id", omitDefault: true },
  });

/** Sin `R-PRODUCCION-COSTOS`: la columna Total no existe ni ordena. */
export const SALIDAS_MAQUILA_TABLE = tableWith(SALIDA_MAQUILA_ORDERING_FIELDS);
/** Con `R-PRODUCCION-COSTOS`: también ordena por `total`. */
export const SALIDAS_MAQUILA_TABLE_WITH_TOTAL = tableWith([...SALIDA_MAQUILA_ORDERING_FIELDS, "total"]);

export type SalidasMaquilaFilterValues = ServerTableFilterValues<typeof FILTERS>;

export type SalidasMaquilaFilterKey = keyof SalidasMaquilaFilterValues;

/** Petición del listado: la de la tabla más el estatus de la pestaña. */
export const salidaMaquilaListRequest = (
  tab: SalidaMaquilaTab,
  request: Readonly<Record<string, string | number>>,
): Record<string, string | number> => ({ ...request, estatus: SALIDA_MAQUILA_TAB_ESTATUS[tab] });

/** Parámetros de `resumen/`: los criterios sin orden. */
export const salidaMaquilaResumenParams = (criteria: Readonly<Record<string, string>>) =>
  Object.fromEntries(Object.entries(criteria).filter(([key]) => key !== "ordering"));

/**
 * Llaves bajo `["salidas-maquila"]` (alta, cancelación y recepciones ya
 * invalidan ese prefijo). La sección de SM del detalle de OP/OB/OR sigue en
 * `["salidas-maquila", filtros]`, sin paginar.
 */
export const SALIDAS_MAQUILA_KEY = ["salidas-maquila"] as const;
export const salidasMaquilaTableKey = (tab: SalidaMaquilaTab) => [...SALIDAS_MAQUILA_KEY, "tabla", tab] as const;
