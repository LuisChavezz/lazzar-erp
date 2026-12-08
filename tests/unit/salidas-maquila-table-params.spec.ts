import { expect, test } from "@playwright/test";
import {
  SALIDA_MAQUILA_TABS,
  SALIDAS_MAQUILA_TABLE,
  SALIDAS_MAQUILA_TABLE_WITH_TOTAL,
  salidaMaquilaListRequest,
  salidaMaquilaResumenParams,
} from "@/src/features/maquila-outputs/constants/salidasMaquilaTable";
import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import { readServerTableState, serverTableRequest } from "@/src/utils/serverTableParams";

/**
 * EC-1047: salidas a maquila en modo servidor. El listado es ESTRICTO
 * (EC-1063) y ordenar por `total` sin `R-PRODUCCION-COSTOS` da 400.
 */

// Listas blancas del backend (`produccion/api/salidas_maquila.py`).
const LIST_PARAMS = ["op", "ob", "orden_r", "centro_confeccion", "origen", "estatus", "search", "ordering", "limit", "offset"];
const RESUMEN_PARAMS = ["origen", "op", "ob", "orden_r", "centro_confeccion", "search"];
const ORDERING = ["folio", "origen", "centro_confeccion_nombre", "fecha_envio", "fecha_compromiso", "total_piezas", "recepcion_folio", "total"];

const URLS = [
  "",
  "?origen=OB&centro_confeccion=8&search=SM-1&ordering=-fecha_envio&page=2",
  "?op=12&ordering=total",
  "?ordering=-total&origen=XX&op=abc&estatus=RECIBIDA&foo=1",
  "?ordering=-id",
];

const adapter = limitOffsetAdapter<{ id: number }>();

for (const [label, definition, withTotal] of [
  ["sin costos", SALIDAS_MAQUILA_TABLE, false],
  ["con costos", SALIDAS_MAQUILA_TABLE_WITH_TOTAL, true],
] as const) {
  test(`${label}: nada fuera de la lista blanca; total solo con costos`, () => {
    for (const tab of SALIDA_MAQUILA_TABS) {
      for (const url of URLS) {
        const query = new URLSearchParams(url);
        const table = serverTableRequest(definition, readServerTableState(definition, (k) => query.get(k)), adapter);
        const request = salidaMaquilaListRequest(tab, table);
        for (const key of Object.keys(request)) expect(LIST_PARAMS, `${tab} ${url} → ${key}`).toContain(key);
        for (const term of String(request.ordering ?? "").split(",").filter(Boolean)) {
          const field = term.replace(/^-/, "");
          expect(ORDERING).toContain(field);
          if (!withTotal) expect(field).not.toBe("total");
        }
        expect(["ENVIADA", "RECIBIDA", "CANCELADA"]).toContain(request.estatus);
        const criteria = Object.fromEntries(
          Object.entries(table).filter(([key]) => key !== "limit" && key !== "offset"),
        ) as Record<string, string>;
        for (const key of Object.keys(salidaMaquilaResumenParams(criteria))) expect(RESUMEN_PARAMS).toContain(key);
      }
    }
  });
}

test("cada pestaña pide un solo estatus y sin orden elegido no se envía ordering", () => {
  expect(salidaMaquilaListRequest("maquila", {})).toEqual({ estatus: "ENVIADA" });
  expect(salidaMaquilaListRequest("recibidas", {})).toEqual({ estatus: "RECIBIDA" });
  expect(salidaMaquilaListRequest("canceladas", {})).toEqual({ estatus: "CANCELADA" });
  const state = readServerTableState(SALIDAS_MAQUILA_TABLE, () => null);
  expect(serverTableRequest(SALIDAS_MAQUILA_TABLE, state, adapter)).toEqual({ limit: 20, offset: 0 });
});
