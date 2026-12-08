import { expect, test } from "@playwright/test";
import {
  PRE_ORDER_TABS,
  preOrderListRequest,
  preOrderResumenParams,
  preOrdersTable,
} from "@/src/features/pre-orders/constants/preOrdersTable";
import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import { readServerTableState, serverTableRequest } from "@/src/utils/serverTableParams";

/**
 * EC-1047: la bandeja de pre-órdenes en modo servidor. El listado es ESTRICTO
 * (EC-1063): nada fuera de su lista blanca debe salir nunca.
 */

// Listas blancas del backend (`produccion/api/views.py`, `PreOrdenViewSet`).
const LIST_PARAMS = ["origen", "pedido", "estatus", "urgente", "search", "ordering", "limit", "offset"];
const RESUMEN_PARAMS = ["origen", "pedido", "search"];
const ORDERING = [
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
  "estatus",
  "pedido__folio",
  "op__folio_op",
  "sucursal__nombre",
];
const VALID_STATUSES = [
  "pendiente_aceptar",
  "pendiente_validar",
  "faltan_materiales",
  "en_compra",
  "lista",
  "convertida",
  "cancelada",
  "rechazada",
];

const URLS = [
  "",
  "?search=P-0001&ordering=-semaforo&page=2",
  "?ordering=-id&estatus=lista&urgente=true&foo=1",
  "?ordering=dias_en_estatus&page_size=100",
  "?ordering=pk",
];

const adapter = limitOffsetAdapter<{ id: number }>();

test("ninguna pestaña envía parámetros, estatus ni orden fuera de la lista blanca", () => {
  for (const tab of PRE_ORDER_TABS) {
    for (const url of URLS) {
      const query = new URLSearchParams(url);
      const table = serverTableRequest(preOrdersTable, readServerTableState(preOrdersTable, (k) => query.get(k)), adapter);
      const request = preOrderListRequest(tab, table);
      for (const key of Object.keys(request)) expect(LIST_PARAMS, `${tab} ${url} → ${key}`).toContain(key);
      for (const term of String(request.ordering ?? "").split(",").filter(Boolean)) {
        expect(ORDERING).toContain(term.replace(/^-/, ""));
      }
      for (const status of String(request.estatus ?? "").split(",").filter(Boolean)) {
        expect(VALID_STATUSES).toContain(status);
      }
      const criteria = Object.fromEntries(
        Object.entries(table).filter(([key]) => key !== "limit" && key !== "offset"),
      ) as Record<string, string>;
      for (const key of Object.keys(preOrderResumenParams(criteria))) expect(RESUMEN_PARAMS).toContain(key);
    }
  }
});

test("la pestaña pide urgente o su lista de estatus, y sin orden elegido no se envía ordering", () => {
  expect(preOrderListRequest("urgentes", { limit: 20, offset: 0 })).toEqual({ limit: 20, offset: 0, urgente: "true" });
  expect(preOrderListRequest("curso", {})).toEqual({
    estatus: "pendiente_aceptar,pendiente_validar,faltan_materiales,en_compra,lista",
  });
  expect(preOrderListRequest("completadas", {})).toEqual({ estatus: "convertida,cancelada,rechazada" });
  const state = readServerTableState(preOrdersTable, () => null);
  expect(serverTableRequest(preOrdersTable, state, adapter)).toEqual({ limit: 20, offset: 0 });
});
