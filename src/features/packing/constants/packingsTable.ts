import { defineServerTable } from "@/src/utils/serverTableParams";

/** Prefijo de TODAS las consultas del listado de embarques (lista y KPIs): se invalida por él. */
export const PACKINGS_KEY = ["packings"] as const;

/**
 * Contrato del listado con `GET /wms/packings/?vista=lista` (nucleo-erp#1509):
 * - Sin filtros de columna: el endpoint no los tiene.
 * - `search`: folio del embarque, del surtido o del pedido, u operador.
 * - `ordering`: los campos de `fields`, con `-id` de desempate fijo. El backend
 *   no ordena por peso.
 * - Paginación `limit`/`offset`.
 */
export const packingsTable = defineServerTable({
  filters: {},
  search: { param: "search" },
  ordering: {
    fields: [
      "folio",
      "picking_folio",
      "pedido_folio",
      "estado",
      "numero_cajas",
      "operador_nombre",
      "created_at",
    ],
    default: "-created_at",
    tiebreaker: "-id",
  },
});
