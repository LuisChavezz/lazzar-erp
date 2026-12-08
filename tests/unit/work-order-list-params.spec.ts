import { expect, test } from "@playwright/test";
import {
  monthToDateRange,
  workOrderListRequest,
  workOrderListTables,
  workOrderOrderingFields,
  workOrderResumenParams,
  type WorkOrderListConfig,
  type WorkOrderTab,
} from "@/src/features/work-order-avances/constants/workOrderListTable";
import { EMBROIDERY_LIST_CONFIG } from "@/src/features/embroidery/constants/embroideryListConfig";
import { REFLECTIVE_LIST_CONFIG } from "@/src/features/reflective-orders/constants/reflectiveListConfig";
import { CORTE_MANGA_LIST_CONFIG } from "@/src/features/corte-manga/constants/corteMangaListConfig";
import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import { readServerTableState, serverTableRequest } from "@/src/utils/serverTableParams";
import { parseUrlListTab, urlListTabQuery } from "@/src/utils/urlListTab";

/**
 * EC-1047: los listados de OB, OR y OCM en modo servidor. El backend es
 * ESTRICTO (EC-1063): un parámetro o un `ordering` fuera de su lista blanca da
 * 400. Estas pruebas recorren estados de URL (válidos e inválidos) y
 * comprueban que nada fuera de las listas del backend sale nunca.
 */

// Listas blancas del backend (nucleo-erp `produccion/api/views.py`, EC-1063).
const LIST_PARAMS_BASE = [
  "sucursal",
  "pedido",
  "usuario_asignado",
  "fecha_inicio_desde",
  "fecha_inicio_hasta",
  "con_observaciones",
  "search",
  "ligero",
  "ordering",
  "limit",
  "offset",
];
const RESUMEN_PARAMS_BASE = [
  "sucursal",
  "pedido",
  "usuario_asignado",
  "fecha_inicio_desde",
  "fecha_inicio_hasta",
  "con_observaciones",
  "search",
];
const ORDERING_BASE = [
  "pedido_folio",
  "pedido__folio",
  "sucursal_nombre",
  "sucursal__nombre",
  "fecha_pedido",
  "fecha_vence",
  "cantidad_total",
  "avance",
  "fecha_inicio",
  "prioridad",
  "observaciones",
];

const BACKEND: Record<string, { list: string[]; resumen: string[]; ordering: string[] }> = {
  ob: {
    list: [...LIST_PARAMS_BASE, "estatus_bordado", "cobertura"],
    resumen: [...RESUMEN_PARAMS_BASE, "cobertura"],
    ordering: [...ORDERING_BASE, "folio_bordado", "estatus_bordado", "cobertura", "proveedor_nombre"],
  },
  or: {
    list: [...LIST_PARAMS_BASE, "estatus_reflejante", "cobertura"],
    resumen: [...RESUMEN_PARAMS_BASE, "cobertura"],
    ordering: [...ORDERING_BASE, "folio_reflejante", "estatus_reflejante", "cobertura", "usuario_nombre"],
  },
  ocm: {
    list: [...LIST_PARAMS_BASE, "estatus_corte"],
    resumen: RESUMEN_PARAMS_BASE,
    ordering: [...ORDERING_BASE, "folio_ocm", "estatus_corte", "usuario_nombre"],
  },
};

const CONFIGS: Array<[keyof typeof BACKEND, WorkOrderListConfig]> = [
  ["ob", EMBROIDERY_LIST_CONFIG],
  ["or", REFLECTIVE_LIST_CONFIG],
  ["ocm", CORTE_MANGA_LIST_CONFIG],
];

// URLs de prueba: vacías, completas y con basura que debe descartarse.
const URLS = [
  "",
  "?mes=2026-02&con_observaciones=true&search=OB-1",
  "?cobertura=false&usuario_asignado=12&sucursal=3&ordering=-avance&page=3&page_size=50",
  "?estatus_bordado=7&estatus_reflejante=5&estatus_corte=5&ordering=cantidad_total",
  "?estatus_bordado=2&estatus_reflejante=3&estatus_corte=1&ordering=-usuario_nombre",
  "?mes=2026-13&cobertura=si&usuario_asignado=abc&ordering=-id&foo=bar&pedido_folio=x",
  "?ordering=pk&page_size=7&tab=otra",
  "?ordering=-proveedor_nombre&mes=1899-12",
  // Los filtros de fecha de OP (EC-1068) no existen en OB/OR/OCM.
  "?mes_inicio=2026-02&mes_fin=2026-03&fecha_fin_desde=2026-01-01",
];

const adapter = limitOffsetAdapter<{ id: number }>();

for (const [section, config] of CONFIGS) {
  const tables = workOrderListTables(config);
  for (const tab of ["curso", "terminadas"] as WorkOrderTab[]) {
    test(`${section}/${tab}: nunca envía parámetros ni orden fuera de la lista blanca`, () => {
      for (const url of URLS) {
        const query = new URLSearchParams(url);
        const state = readServerTableState(tables[tab], (key) => query.get(key));
        const table = serverTableRequest(tables[tab], state, adapter);
        const request = workOrderListRequest(config, tab, table);
        for (const key of Object.keys(request)) expect(BACKEND[section].list, `${url} → ${key}`).toContain(key);
        const ordering = String(request.ordering ?? "");
        for (const term of ordering.split(",").filter(Boolean)) {
          expect(BACKEND[section].ordering, `${url} → ordering ${term}`).toContain(term.replace(/^-/, ""));
        }
        // Estatus siempre dentro de la pestaña.
        for (const code of String(request[config.statusParam]).split(",")) {
          expect(config.tabStatuses[tab]).toContain(code);
        }
        const criteria = Object.fromEntries(
          Object.entries(table).filter(([key]) => key !== "limit" && key !== "offset"),
        ) as Record<string, string>;
        for (const key of Object.keys(workOrderResumenParams(config, criteria))) {
          expect(BACKEND[section].resumen, `${url} → resumen ${key}`).toContain(key);
        }
      }
    });
  }

  test(`${section}: cada nombre de orden de la tabla está en la lista blanca`, () => {
    for (const field of workOrderOrderingFields(config)) expect(BACKEND[section].ordering).toContain(field);
  });
}

test("el mes de la URL se traduce al rango del mes completo", () => {
  expect(monthToDateRange("2026-02")).toEqual({ desde: "2026-02-01", hasta: "2026-02-28" });
  expect(monthToDateRange("2028-02")).toEqual({ desde: "2028-02-01", hasta: "2028-02-29" });
  expect(monthToDateRange("2026-12")).toEqual({ desde: "2026-12-01", hasta: "2026-12-31" });
  const request = workOrderListRequest(EMBROIDERY_LIST_CONFIG, "curso", { mes: "2026-04", limit: 20, offset: 0 });
  expect(request).toMatchObject({ fecha_inicio_desde: "2026-04-01", fecha_inicio_hasta: "2026-04-30" });
  expect(request).not.toHaveProperty("mes");
});

test("la pestaña decide los estatus si el encabezado no filtra uno", () => {
  expect(workOrderListRequest(EMBROIDERY_LIST_CONFIG, "curso", {})).toMatchObject({
    estatus_bordado: "1,2,3,4,5,6",
    ligero: "true",
  });
  expect(workOrderListRequest(EMBROIDERY_LIST_CONFIG, "terminadas", {})).toMatchObject({ estatus_bordado: "7,8" });
  expect(workOrderListRequest(CORTE_MANGA_LIST_CONFIG, "curso", { estatus_corte: "6" })).toMatchObject({
    estatus_corte: "6",
  });
  expect(workOrderListRequest(REFLECTIVE_LIST_CONFIG, "terminadas", {})).toMatchObject({
    estatus_reflejante: "5,7",
  });
});

test("el resumen no lleva estatus ni orden", () => {
  expect(
    workOrderResumenParams(REFLECTIVE_LIST_CONFIG, {
      estatus_reflejante: "3",
      ordering: "-avance",
      search: "x",
      mes: "2026-01",
    }),
  ).toEqual({ search: "x", fecha_inicio_desde: "2026-01-01", fecha_inicio_hasta: "2026-01-31" });
});

test("pestaña en la URL: por defecto sin parámetro; al cambiar vuelve a la página 1 y quita el estatus", () => {
  expect(parseUrlListTab(["curso", "terminadas"], null, "curso")).toBe("curso");
  expect(parseUrlListTab(["curso", "terminadas"], "terminadas", "curso")).toBe("terminadas");
  expect(parseUrlListTab(["curso", "terminadas"], "otra", "curso")).toBe("curso");
  const current = new URLSearchParams("page=3&estatus_bordado=2&search=a");
  const next = urlListTabQuery(current, "terminadas", { defaultTab: "curso", resetKeys: ["estatus_bordado"] });
  expect(next?.toString()).toBe("search=a&tab=terminadas");
  expect(urlListTabQuery(new URLSearchParams("tab=terminadas"), "terminadas", { defaultTab: "curso" })).toBeNull();
  expect(urlListTabQuery(new URLSearchParams("tab=terminadas&page=2"), "curso", { defaultTab: "curso" })?.toString()).toBe("");
});
