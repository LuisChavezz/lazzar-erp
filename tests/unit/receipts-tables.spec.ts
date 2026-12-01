import { expect, test } from "@playwright/test";
import { QueryClient } from "@tanstack/react-query";
import { getReceiptColumns } from "@/src/features/receipts/components/ReceiptColumns";
import {
  parseReceiptTab,
  RECEIPT_TABLES,
  RECEIPT_TABS,
  RECEIPTS_FILTROS_KEY,
  RECEIPTS_KEY,
  RECEIPTS_RESUMEN_KEY,
  receiptsTabKey,
  type ReceiptTab,
} from "@/src/features/receipts/constants/receiptsTables";
import { receiptsApiParams } from "@/src/features/receipts/utils/receiptsApiParams";
import { patchCachedRowById } from "@/src/utils/cachedRows";
import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import {
  readServerTableState,
  serverTableListKey,
  serverTableRequest,
  toServerTableCriteria,
  writeServerTableQuery,
} from "@/src/utils/serverTableParams";

/** EC-991: contrato de Recepciones de WMS en modo servidor con nucleo-erp#1535. */

const stateOf = (tab: ReceiptTab, qs: string) => {
  const query = new URLSearchParams(qs);
  return readServerTableState(RECEIPT_TABLES[tab], (key) => query.get(key));
};
/** Lo que recibe el endpoint (sin paginación) con esa URL: también lo que pide la exportación. */
const apiParams = (tab: ReceiptTab, qs: string) =>
  receiptsApiParams(tab, toServerTableCriteria(RECEIPT_TABLES[tab], stateOf(tab, qs)));

const ORDERING = "-fecha_recepcion,-id";

test.describe("pestaña", () => {
  test("sin parámetro o con uno inválido → Pendientes", () => {
    for (const value of [null, "", "xyz", "Completas", "completas ", "constructor"]) {
      expect(parseReceiptTab(value)).toBe("pendientes");
    }
    for (const tab of RECEIPT_TABS) expect(parseReceiptTab(tab)).toBe(tab);
  });

  test("sin estatus elegido pide todos los suyos; con uno, solo ese", () => {
    expect(apiParams("pendientes", "")).toEqual({ estatus: "1,3,4", ordering: ORDERING });
    expect(apiParams("completas", "")).toEqual({ estatus: "2,5", ordering: ORDERING });
    expect(apiParams("canceladas", "")).toEqual({ estatus: "6", ordering: ORDERING });
    expect(apiParams("pendientes", "pe_estatus=4")).toMatchObject({ estatus: "4" });
    expect(apiParams("completas", "co_estatus=2")).toMatchObject({ estatus: "2" });
  });

  test("un estatus de otra pestaña (o una lista) no cambia el conjunto", () => {
    for (const estatus of ["2", "5", "6", "1,4", "7", ""]) {
      expect(apiParams("pendientes", `pe_estatus=${estatus}`)).toMatchObject({ estatus: "1,3,4" });
    }
    expect(apiParams("completas", "co_estatus=6")).toMatchObject({ estatus: "2,5" });
    expect(apiParams("canceladas", "ca_estatus=4")).toMatchObject({ estatus: "6" });
  });

  test("el estado de una pestaña no pasa a otra", () => {
    const url = "tab=completas&pe_search=RC-1&pe_page=3&co_search=RC-2&estatus=6&search=RC-3";
    expect(apiParams("pendientes", url)).toEqual({ search: "RC-1", estatus: "1,3,4", ordering: ORDERING });
    expect(apiParams("completas", url)).toEqual({ search: "RC-2", estatus: "2,5", ordering: ORDERING });
    expect(apiParams("canceladas", url)).toEqual({ estatus: "6", ordering: ORDERING });
    expect(stateOf("completas", url).page).toBe(1);
    // Escribir una conserva `?tab=` y lo de las demás.
    const written = writeServerTableQuery(
      RECEIPT_TABLES.completas,
      { ...stateOf("completas", url), page: 2 },
      new URLSearchParams(url),
    );
    expect(Object.fromEntries(written)).toEqual({
      ...Object.fromEntries(new URLSearchParams(url)),
      co_page: "2",
    });
  });
});

test.describe("filtros, búsqueda y orden", () => {
  test("van con los nombres del endpoint", () => {
    expect(
      apiParams(
        "completas",
        "co_pedido=13&co_proveedor=4&co_tipo_origen=SM&co_con_rechazos=false" +
          "&co_fecha_desde=2026-11-01&co_fecha_hasta=2026-11-30&co_search=A-1&co_ordering=folio",
      ),
    ).toEqual({
      pedido: "13",
      proveedor: "4",
      tipo_origen: "SM",
      con_rechazos: "false",
      fecha_desde: "2026-11-01",
      fecha_hasta: "2026-11-30",
      search: "A-1",
      estatus: "2,5",
      ordering: "folio,-id",
    });
  });

  test("Sin pedido e Interno se traducen a con_pedido y con_proveedor", () => {
    expect(apiParams("pendientes", "pe_pedido=sin_pedido&pe_proveedor=sin_proveedor")).toEqual({
      con_pedido: "false",
      con_proveedor: "false",
      estatus: "1,3,4",
      ordering: ORDERING,
    });
    // Cada opción "sin …" solo vale en su filtro.
    expect(apiParams("pendientes", "pe_pedido=sin_proveedor&pe_proveedor=sin_pedido")).toEqual({
      estatus: "1,3,4",
      ordering: ORDERING,
    });
  });

  test("lo inválido no se envía", () => {
    expect(
      apiParams(
        "pendientes",
        "pe_pedido=0&pe_proveedor=Ana&pe_tipo_origen=XX&pe_con_rechazos=1&pe_fecha_desde=2026-13-01" +
          "&pe_con_pedido=false&pe_con_proveedor=false&pe_ordering=piezas_recibidas",
      ),
    ).toEqual({ estatus: "1,3,4", ordering: ORDERING });
    // Un rango invertido no se envía: el backend respondería 400.
    expect(apiParams("pendientes", "pe_fecha_desde=2026-12-01&pe_fecha_hasta=2026-11-01")).toEqual({
      estatus: "1,3,4",
      ordering: ORDERING,
    });
  });

  test("el desempate se envía pero no se escribe en la URL", () => {
    const state = stateOf("pendientes", "pe_ordering=-proveedor__nombre&pe_page=2");
    expect(serverTableRequest(RECEIPT_TABLES.pendientes, state, limitOffsetAdapter())).toEqual({
      ordering: "-proveedor__nombre,-id",
      limit: 20,
      offset: 20,
    });
    expect(
      writeServerTableQuery(RECEIPT_TABLES.pendientes, state, new URLSearchParams()).toString(),
    ).toBe("pe_ordering=-proveedor__nombre&pe_page=2");
  });

  test("cada columna usa órdenes y filtros de su tabla, y no queda ninguno sin columna", () => {
    for (const tab of RECEIPT_TABS) {
      const metas = getReceiptColumns({ tab, onViewDetail: () => undefined }).map((column) => column.meta);
      const table = RECEIPT_TABLES[tab];
      const sorts = metas.flatMap((meta) => meta?.serverSort ?? []);
      const filters = metas.flatMap((meta) => meta?.serverFilter ?? []);
      expect(sorts.sort()).toEqual([...table.ordering!.fields].sort());
      // El rango de fechas escribe sus dos filtros sin `meta.serverFilter`.
      expect([...filters, "fecha_desde", "fecha_hasta"].sort()).toEqual(Object.keys(table.filters).sort());
    }
    expect(Object.keys(RECEIPT_TABLES.canceladas.filters)).not.toContain("estatus");
  });
});

test.describe("caché", () => {
  const pageKey = (tab: ReceiptTab) =>
    serverTableListKey(
      receiptsTabKey(tab),
      serverTableRequest(RECEIPT_TABLES[tab], stateOf(tab, ""), limitOffsetAdapter()),
    );
  const regresoKey = ["receipts", "salida-maquila-regreso", 5, [40]];

  const seeded = () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(["receipts"], [{ id: 40, estatus: 5 }]);
    queryClient.setQueryData(pageKey("completas"), {
      count: 2,
      next: null,
      previous: null,
      results: [{ id: 40, estatus: 5 }, { id: 41, estatus: 5 }],
    });
    queryClient.setQueryData(pageKey("pendientes"), { count: 0, next: null, previous: null, results: [] });
    queryClient.setQueryData(RECEIPTS_RESUMEN_KEY, { pendientes: 0, completas: 2, canceladas: 0 });
    queryClient.setQueryData(RECEIPTS_FILTROS_KEY, { pedidos: [{ id: 40, folio: "P-1" }], proveedores: [] });
    queryClient.setQueryData(regresoKey, { 40: { recibidas: 3, nombre: null } });
    return queryClient;
  };

  test('invalidar ["receipts"] alcanza las pestañas, los contadores y las opciones', async () => {
    const queryClient = seeded();
    await queryClient.invalidateQueries({ queryKey: RECEIPTS_KEY });
    const keys = [
      ["receipts"],
      pageKey("completas"),
      pageKey("pendientes"),
      RECEIPTS_RESUMEN_KEY,
      RECEIPTS_FILTROS_KEY,
      regresoKey,
    ];
    for (const key of keys) expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
  });

  test("revertir calidad escribe la fila en la lista completa y en la página, y en nada más", async () => {
    const queryClient = seeded();
    const before = {
      resumen: queryClient.getQueryData(RECEIPTS_RESUMEN_KEY),
      filtros: queryClient.getQueryData(RECEIPTS_FILTROS_KEY),
      regreso: queryClient.getQueryData(regresoKey),
    };
    // Igual que `qualityRevertAction`.
    await patchCachedRowById<{ id: number; estatus: number }>(queryClient, ["receipts"], 40, (row) => ({
      ...row,
      estatus: 4,
    }));
    expect(queryClient.getQueryData(["receipts"])).toEqual([{ id: 40, estatus: 4 }]);
    expect(queryClient.getQueryData(pageKey("completas"))).toMatchObject({
      count: 2,
      results: [{ id: 40, estatus: 4 }, { id: 41, estatus: 5 }],
    });
    expect({
      resumen: queryClient.getQueryData(RECEIPTS_RESUMEN_KEY),
      filtros: queryClient.getQueryData(RECEIPTS_FILTROS_KEY),
      regreso: queryClient.getQueryData(regresoKey),
    }).toEqual(before);
  });
});
