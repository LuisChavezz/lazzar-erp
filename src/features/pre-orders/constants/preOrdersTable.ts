import { defineServerTable } from "@/src/utils/serverTableParams";
import type { PreOrderStatus } from "../interfaces/pre-order.interface";

/**
 * Bandeja de pre-órdenes en MODO SERVIDOR (EC-1047, sobre EC-1046/EC-1063).
 * Todo PURO, para probarlo sin React.
 *
 * - **Pestaña** (`?tab=`, fuera de la definición; "En curso" sin parámetro):
 *   Urgentes pide `urgente=true` (la regla del backend: abierta y pendiente de
 *   aceptar, lista, de vuelta por consumo con faltantes o en rojo); En curso y
 *   Completadas, su lista de `estatus`. Las urgentes también están en curso.
 * - **Orden**: los nombres de la lista blanca del backend. Sin orden elegido no
 *   se envía `ordering` y rige el del backend (`-id`): `id` no está en su lista
 *   y daría 400.
 * - **Conteos** de las pestañas: `resumen-estatus/` con los mismos criterios
 *   salvo estatus, urgente y orden (no los acepta).
 */

export const PRE_ORDER_TABS = ["urgentes", "curso", "completadas"] as const;
export type PreOrderTab = (typeof PRE_ORDER_TABS)[number];
export const PRE_ORDER_DEFAULT_TAB: PreOrderTab = "curso";

export const PRE_ORDER_OPEN_STATUSES: readonly PreOrderStatus[] = [
  "pendiente_aceptar",
  "pendiente_validar",
  "faltan_materiales",
  "en_compra",
  "lista",
];
export const PRE_ORDER_CLOSED_STATUSES: readonly PreOrderStatus[] = ["convertida", "cancelada", "rechazada"];

/** Lista blanca de `ordering` (EC-1063); una columna sin nombre aquí no ordena. */
export const PRE_ORDER_ORDERING_FIELDS = [
  "referencia",
  "cliente_nombre",
  "estatus_display",
  "semaforo",
  "fecha_compromiso",
  "fecha_estimada_material",
  "materiales_faltantes",
  "dias_en_estatus",
  "piezas_total",
  "op_folio",
] as const;

export const preOrdersTable = defineServerTable({
  filters: {},
  search: { param: "search" },
  ordering: { fields: PRE_ORDER_ORDERING_FIELDS, default: "-id", omitDefault: true },
});

/** Petición del listado: la de la tabla más lo que pide la pestaña. */
export const preOrderListRequest = (
  tab: PreOrderTab,
  request: Readonly<Record<string, string | number>>,
): Record<string, string | number> => ({
  ...request,
  ...(tab === "urgentes"
    ? { urgente: "true" }
    : { estatus: (tab === "curso" ? PRE_ORDER_OPEN_STATUSES : PRE_ORDER_CLOSED_STATUSES).join(",") }),
});

/** Parámetros de `resumen-estatus/`: los criterios sin orden. */
export const preOrderResumenParams = (
  criteria: Readonly<Record<string, string>>,
): Record<string, string> =>
  Object.fromEntries(Object.entries(criteria).filter(([key]) => key !== "ordering"));

/** Llaves bajo `["pre-orders"]`: invalidar ese prefijo refresca tabla, conteos y badge. */
export const PRE_ORDERS_KEY = ["pre-orders"] as const;
export const preOrdersTableKey = (tab: PreOrderTab) => [...PRE_ORDERS_KEY, "tabla", tab] as const;
export const preOrdersResumenKey = (params: Readonly<Record<string, string>>) =>
  [...PRE_ORDERS_KEY, "resumen-estatus", params] as const;
