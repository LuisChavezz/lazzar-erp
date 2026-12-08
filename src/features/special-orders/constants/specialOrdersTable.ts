import { PEDIDO_CLASIFICACIONES } from "@/src/features/orders/constants/pedidoStatus";
import {
  booleanParam,
  csvEnumParam,
  defineServerTable,
  monthParam,
  textParam,
} from "@/src/utils/serverTableParams";

/**
 * Pedidos especiales ("Fabricación especial") en MODO SERVIDOR (EC-1047, sobre
 * EC-1046/EC-1063). Todo PURO.
 *
 * - **Pestaña** (`?tab=`; "En proceso" sin parámetro): `completo=false` o
 *   `completo=true` (todas las tallas con SKU).
 * - **Orden por defecto** `-atrasado`: los atrasados primero y, dentro de cada
 *   grupo, el desempate del backend (`-fecha_confirmacion, -id`), el mismo que
 *   armaba antes la vista. Elegir una columna ordena solo por ella.
 * - **Cliente**: igualdad exacta, un valor (`?cliente_nombre=`); sus opciones
 *   salen de `clientes/`, con los mismos filtros salvo el propio cliente.
 * - **Conteos**: `resumen/` con los criterios de la tabla salvo `completo` y el
 *   orden (no los acepta).
 */

export const SPECIAL_ORDER_TABS = ["proceso", "completos"] as const;
export type SpecialOrderTab = (typeof SPECIAL_ORDER_TABS)[number];
export const SPECIAL_ORDER_DEFAULT_TAB: SpecialOrderTab = "proceso";

/** Etapas de `siguiente_paso` del backend (la misma regla que `getSiguientePaso`). */
export const SIGUIENTE_PASO_CODES = ["sku", "validar", "material", "op", "produccion", "terminado"] as const;

/** Lista blanca de `ordering` (EC-1063); una columna sin nombre aquí no ordena. */
export const SPECIAL_ORDER_ORDERING_FIELDS = [
  "folio",
  "cliente_nombre",
  "clasificacion",
  "fecha_compromiso",
  "piezas_total",
  "siguiente_paso",
  "pre_orden",
  "sku_avance",
  "fecha_confirmacion",
  "atrasado",
] as const;

export const specialOrdersTable = defineServerTable({
  filters: {
    atrasado: booleanParam,
    cliente_nombre: textParam,
    clasificacion: csvEnumParam(PEDIDO_CLASIFICACIONES),
    fecha_confirmacion_mes: monthParam,
    siguiente_paso: csvEnumParam(SIGUIENTE_PASO_CODES),
  },
  search: { param: "search" },
  ordering: { fields: SPECIAL_ORDER_ORDERING_FIELDS, default: "-atrasado" },
});

const tabCompleto = (tab: SpecialOrderTab) => (tab === "completos" ? "true" : "false");

/** Petición del listado: la de la tabla más el `completo` de la pestaña. */
export const specialOrderListRequest = (
  tab: SpecialOrderTab,
  request: Readonly<Record<string, string | number>>,
): Record<string, string | number> => ({ ...request, completo: tabCompleto(tab) });

const without = (criteria: Readonly<Record<string, string>>, keys: readonly string[]) =>
  Object.fromEntries(Object.entries(criteria).filter(([key]) => !keys.includes(key)));

/** Parámetros de `resumen/`: los criterios sin orden (tampoco lleva `completo`). */
export const specialOrderResumenParams = (criteria: Readonly<Record<string, string>>) =>
  without(criteria, ["ordering"]);

/** Tope de clientes por búsqueda (`clientes/`, máximo del backend). */
export const SPECIAL_ORDER_CLIENTES_LIMIT = 50;

/**
 * Parámetros de `clientes/` (faceta): los filtros de la tabla salvo el propio
 * cliente, la búsqueda del listado (la de aquí es por nombre) y el orden, más
 * el `completo` de la pestaña y lo tecleado en el menú.
 */
export const specialOrderClientesParams = (
  tab: SpecialOrderTab,
  criteria: Readonly<Record<string, string>>,
  query: string,
): Record<string, string | number> => ({
  ...without(criteria, ["cliente_nombre", "search", "ordering"]),
  completo: tabCompleto(tab),
  ...(query.trim() !== "" ? { search: query.trim() } : {}),
  limit: SPECIAL_ORDER_CLIENTES_LIMIT,
});

/** Llaves bajo `["special-orders"]`: invalidar ese prefijo refresca tabla, conteos y clientes. */
export const SPECIAL_ORDERS_KEY = ["special-orders"] as const;
export const specialOrdersTableKey = (tab: SpecialOrderTab) => [...SPECIAL_ORDERS_KEY, "tabla", tab] as const;
