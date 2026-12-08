import { expect, test } from "@playwright/test";
import {
  PRODUCTION_ORDER_TABS,
  PRODUCTION_ORDERS_TABLES,
  productionOrderListRequest,
  productionOrderResumenParams,
} from "@/src/features/production-orders/constants/productionOrdersTable";
import { pageNumberAdapter } from "@/src/utils/serverListAdapters";
import { readServerTableState, serverTableRequest } from "@/src/utils/serverTableParams";

/**
 * EC-1047: listado de OP en modo servidor. El listado es ESTRICTO (EC-1063),
 * pagina con `page`/`page_size` (no acepta `limit`/`offset`) y `op_id` no está
 * en su lista de orden.
 */

// Listas blancas del backend (`produccion/api/views.py`, `OrdenProduccionViewSet`).
const LIST_PARAMS = ["estatus_op", "sucursal", "pedido", "fecha_desde", "fecha_hasta", "kpi", "search", "ordering", "page", "page_size"];
const RESUMEN_PARAMS = ["sucursal", "pedido", "fecha_desde", "fecha_hasta", "kpi", "search"];
const ORDERING = [
  "folio_op",
  "pedido",
  "centro_confeccion",
  "fecha_pedido",
  "fecha_vence",
  "cantidad_total",
  "ruta_critica",
  "fecha_inicio",
  "fecha_fin",
  "estatus_op",
  "prioridad",
  "pedido__folio",
  "sucursal__nombre",
];

const URLS = [
  "",
  "?estatus_op=3&search=OP-1&ordering=-ruta_critica&page=2&page_size=50",
  "?estatus_op=5&ordering=fecha_fin",
  "?estatus_op=9&ordering=-op_id&limit=5&foo=1&fecha_inicio=2026-01",
  "?ordering=pk&page_size=500",
];

const adapter = pageNumberAdapter<{ op_id: number }>();

test("ninguna pestaña envía parámetros, estatus ni orden fuera de la lista blanca", () => {
  for (const tab of PRODUCTION_ORDER_TABS) {
    const definition = PRODUCTION_ORDERS_TABLES[tab];
    for (const url of URLS) {
      const query = new URLSearchParams(url);
      const table = serverTableRequest(definition, readServerTableState(definition, (k) => query.get(k)), adapter);
      const request = productionOrderListRequest(tab, table);
      for (const key of Object.keys(request)) expect(LIST_PARAMS, `${tab} ${url} → ${key}`).toContain(key);
      for (const term of String(request.ordering).split(",")) expect(ORDERING).toContain(term.replace(/^-/, ""));
      const tabStatuses = tab === "curso" ? ["1", "2", "3", "4", "6"] : ["5", "7"];
      for (const code of String(request.estatus_op).split(",")) expect(tabStatuses).toContain(code);
      const criteria = Object.fromEntries(
        Object.entries(table).filter(([key]) => key !== "page" && key !== "page_size"),
      ) as Record<string, string>;
      for (const key of Object.keys(productionOrderResumenParams(criteria))) expect(RESUMEN_PARAMS).toContain(key);
    }
  }
});

test("la pestaña decide los estatus; por defecto -fecha_inicio con page/page_size", () => {
  const state = readServerTableState(PRODUCTION_ORDERS_TABLES.curso, () => null);
  expect(productionOrderListRequest("curso", serverTableRequest(PRODUCTION_ORDERS_TABLES.curso, state, adapter))).toEqual({
    ordering: "-fecha_inicio",
    page: 1,
    page_size: 20,
    estatus_op: "1,2,3,4,6",
  });
  expect(productionOrderListRequest("terminadas", { estatus_op: "7" })).toEqual({ estatus_op: "7" });
});
