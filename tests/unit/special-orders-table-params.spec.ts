import { expect, test } from "@playwright/test";
import {
  SPECIAL_ORDER_TABS,
  specialOrderClientesParams,
  specialOrderListRequest,
  specialOrderResumenParams,
  specialOrdersTable,
} from "@/src/features/special-orders/constants/specialOrdersTable";
import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import { readServerTableState, serverTableRequest } from "@/src/utils/serverTableParams";

/**
 * EC-1047: pedidos especiales en modo servidor. Listado, `resumen/` y
 * `clientes/` son ESTRICTOS (EC-1063): nada fuera de sus listas debe salir.
 */

// Listas blancas del backend (`produccion/api/views.py`, `PedidoEspecialViewSet`).
const FILTERS = ["cliente_nombre", "clasificacion", "fecha_confirmacion_mes", "atrasado", "siguiente_paso", "search"];
const LIST_PARAMS = [...FILTERS, "completo", "ordering", "limit", "offset"];
const RESUMEN_PARAMS = FILTERS;
const CLIENTES_PARAMS = ["clasificacion", "fecha_confirmacion_mes", "atrasado", "completo", "siguiente_paso", "search", "limit"];
const ORDERING = [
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
];

const URLS = [
  "",
  "?cliente_nombre=ACME%20SA&clasificacion=B&fecha_confirmacion_mes=2026-10&atrasado=true&siguiente_paso=op&search=P-1",
  "?ordering=-sku_avance&page=2&page_size=50&atrasado=false",
  "?clasificacion=Z&siguiente_paso=nada&fecha_confirmacion_mes=2026-13&ordering=-id&completo=true&foo=1",
  "?cliente_nombre=%20%20&ordering=pre_orden",
];

const adapter = limitOffsetAdapter<{ id: number }>();

test("ni el listado, ni resumen/ ni clientes/ reciben parámetros u orden fuera de su lista blanca", () => {
  for (const tab of SPECIAL_ORDER_TABS) {
    for (const url of URLS) {
      const query = new URLSearchParams(url);
      const table = serverTableRequest(specialOrdersTable, readServerTableState(specialOrdersTable, (k) => query.get(k)), adapter);
      const request = specialOrderListRequest(tab, table);
      for (const key of Object.keys(request)) expect(LIST_PARAMS, `${tab} ${url} → ${key}`).toContain(key);
      for (const term of String(request.ordering).split(",")) expect(ORDERING).toContain(term.replace(/^-/, ""));
      // `cliente_nombre` viaja como UN valor (no arreglo: axios lo mandaría como `cliente_nombre[]`).
      if (request.cliente_nombre !== undefined) expect(typeof request.cliente_nombre).toBe("string");
      const criteria = Object.fromEntries(
        Object.entries(table).filter(([key]) => key !== "limit" && key !== "offset"),
      ) as Record<string, string>;
      for (const key of Object.keys(specialOrderResumenParams(criteria))) expect(RESUMEN_PARAMS).toContain(key);
      for (const key of Object.keys(specialOrderClientesParams(tab, criteria, "acm"))) {
        expect(CLIENTES_PARAMS).toContain(key);
      }
    }
  }
});

test("pestaña → completo, orden por defecto -atrasado y faceta de clientes sin el propio cliente", () => {
  const state = readServerTableState(specialOrdersTable, () => null);
  expect(specialOrderListRequest("proceso", serverTableRequest(specialOrdersTable, state, adapter))).toEqual({
    ordering: "-atrasado",
    limit: 20,
    offset: 0,
    completo: "false",
  });
  expect(specialOrderListRequest("completos", {})).toEqual({ completo: "true" });
  expect(
    specialOrderClientesParams("proceso", { cliente_nombre: "X", search: "P-1", clasificacion: "A", ordering: "folio" }, " ac "),
  ).toEqual({ clasificacion: "A", completo: "false", search: "ac", limit: 50 });
});
