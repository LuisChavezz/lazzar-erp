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
// EC-1068: fechas de inicio y fin, solo en OP (listado y `resumen/`).
const OP_DATE_PARAMS = ["fecha_inicio_desde", "fecha_inicio_hasta", "fecha_fin_desde", "fecha_fin_hasta"];
const LIST_PARAMS = ["estatus_op", "sucursal", "pedido", "fecha_desde", "fecha_hasta", "kpi", "search", "ordering", "page", "page_size", ...OP_DATE_PARAMS];
const RESUMEN_PARAMS = ["sucursal", "pedido", "fecha_desde", "fecha_hasta", "kpi", "search", ...OP_DATE_PARAMS];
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
  "?mes_inicio=2026-02&mes_fin=2026-11&search=OP",
  "?mes_inicio=2026-13&mes_fin=abc&fecha_fin_desde=2026-01-01",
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

test("los meses de inicio y fin viajan como rangos del mes, al listado y al resumen", () => {
  const request = productionOrderListRequest("curso", { mes_inicio: "2026-02", mes_fin: "2026-11", page: 1, page_size: 20 });
  expect(request).toMatchObject({
    fecha_inicio_desde: "2026-02-01",
    fecha_inicio_hasta: "2026-02-28",
    fecha_fin_desde: "2026-11-01",
    fecha_fin_hasta: "2026-11-30",
  });
  expect(request).not.toHaveProperty("mes_inicio");
  expect(request).not.toHaveProperty("mes_fin");
  expect(productionOrderResumenParams({ mes_fin: "2026-11", estatus_op: "5", ordering: "folio_op" })).toEqual({
    fecha_fin_desde: "2026-11-01",
    fecha_fin_hasta: "2026-11-30",
  });
});
