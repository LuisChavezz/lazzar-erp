import { expect, test } from "@playwright/test";
import { QueryClient } from "@tanstack/react-query";
import { writeOperationsQuoteActionResult } from "@/src/features/operations/hooks/createOperationsQuoteMutation";
import type {
  OperationsQuote,
  OperationsQuoteActionResponse,
} from "@/src/features/operations/interfaces/operations-quote.interface";
import {
  isSingleCurrency,
  monedaParam,
  operationsQuotesDefinitionFor,
  operationsQuotesTable,
  operationsQuotesTableWithoutAmountRange,
  toOperationsQuotesApiParams,
} from "@/src/features/operations/utils/operationsQuoteListParams";
import { getListRowMontosError } from "@/src/features/operations/utils/operationsQuoteMontos";
import {
  buildQuoteClienteFilterOptions,
  buildQuoteMonedaFilterOptions,
  buildQuoteVendedorFilterOptions,
} from "@/src/features/quotes/utils/quoteFilterOptions";
import { limitOffsetAdapter } from "@/src/utils/serverListAdapters";
import { quotesTable } from "@/src/features/quotes/utils/quoteListParams";
import {
  canonicalServerTableQuery,
  normalizeServerTableSearch,
  readServerTableState,
  serverTableRequest,
} from "@/src/utils/serverTableParams";

/**
 * Listado de cotizaciones de Mesa de Control en modo servidor (EC-1073): URL →
 * estado → parámetros del endpoint, el rango de importe atado a una moneda,
 * la escritura en caché tras una acción y las opciones de los encabezados.
 */

const adapter = limitOffsetAdapter<OperationsQuote>();

/** Lo que la tabla le manda al endpoint para esa query de URL. */
const apiParamsFor = (query: string) => {
  const url = new URLSearchParams(query);
  const definition = operationsQuotesDefinitionFor(url.get("moneda"));
  const state = readServerTableState(definition, (key) => url.get(key));
  return toOperationsQuotesApiParams(serverTableRequest(definition, state, adapter));
};

test.describe("URL → parámetros del endpoint", () => {
  test("vista por defecto: solo la paginación, sin ordering (rige el del backend)", () => {
    expect(apiParamsFor("")).toEqual({ limit: 20, offset: 0 });
  });

  test("el mes va como primer y último día (día de México del backend), meses de 28-31 días", () => {
    expect(apiParamsFor("mes=2026-02")).toMatchObject({
      fecha_desde: "2026-02-01",
      fecha_hasta: "2026-02-28",
    });
    expect(apiParamsFor("mes=2028-02")).toMatchObject({ fecha_hasta: "2028-02-29" });
    expect(apiParamsFor("mes=2026-12")).toMatchObject({
      fecha_desde: "2026-12-01",
      fecha_hasta: "2026-12-31",
    });
    expect(apiParamsFor("mes=2026-12")).not.toHaveProperty("mes");
  });

  test("un mes inválido se ignora", () => {
    expect(apiParamsFor("mes=2026-13")).toEqual({ limit: 20, offset: 0 });
  });

  test("rango de piezas → piezas_min/piezas_max (máximo exclusivo)", () => {
    // "1 a 50": con mínimo 1, para no traer cotizaciones de 0 piezas.
    expect(apiParamsFor("rango_piezas=1-50")).toMatchObject({ piezas_min: "1", piezas_max: "51" });
    expect(apiParamsFor("rango_piezas=51-500")).toMatchObject({
      piezas_min: "51",
      piezas_max: "501",
    });
    expect(apiParamsFor("rango_piezas=mas-500")).toMatchObject({ piezas_min: "501" });
    expect(apiParamsFor("rango_piezas=otro")).toEqual({ limit: 20, offset: 0 });
  });

  test("marcas sin_* y ids van tal cual", () => {
    expect(apiParamsFor("cliente=sin_cliente&vendedor=sin_vendedor&moneda=sin_moneda")).toEqual({
      cliente: "sin_cliente",
      vendedor: "sin_vendedor",
      moneda: "sin_moneda",
      limit: 20,
      offset: 0,
    });
    expect(apiParamsFor("cliente=115&vendedor=7&moneda=USD")).toMatchObject({
      cliente: "115",
      vendedor: "7",
      moneda: "USD",
    });
  });

  test("valores inválidos no llegan al backend: estatus fuera de 2/5, ids raros, moneda malformada", () => {
    expect(apiParamsFor("estatus=3&vendedor=abc&cliente=-1&moneda=MXN1")).toEqual({
      limit: 20,
      offset: 0,
    });
    expect(apiParamsFor("estatus=5")).toMatchObject({ estatus: "5" });
  });

  test("búsqueda en q y orden elegido con -id de desempate (no en la URL)", () => {
    expect(apiParamsFor("q=lazzar&ordering=piezas")).toMatchObject({
      q: "lazzar",
      ordering: "piezas,-id",
    });
    expect(apiParamsFor("ordering=-vendedor_nombre")).toMatchObject({
      ordering: "-vendedor_nombre,-id",
    });
    expect(apiParamsFor("ordering=moneda_codigo")).toMatchObject({
      ordering: "moneda_codigo,-id",
    });
    // Fuera de la lista blanca: se ignora y rige el del backend.
    expect(apiParamsFor("ordering=codigo_postal")).not.toHaveProperty("ordering");
  });

  test("búsqueda por folio como se pinta: sin el \"#\"; el texto va tal cual", () => {
    expect(apiParamsFor("q=%2301850")).toMatchObject({ q: "01850" });
    expect(apiParamsFor("q=%23%2001850")).toMatchObject({ q: "01850" });
    expect(apiParamsFor("q=01850")).toMatchObject({ q: "01850" });
    expect(apiParamsFor("q=lazzar%20sa")).toMatchObject({ q: "lazzar sa" });
    // Un "#" que no va al inicio es parte del texto (OC, razón social).
    expect(apiParamsFor("q=OC%2312")).toMatchObject({ q: "OC#12" });
    // Solo "#": sin búsqueda.
    expect(apiParamsFor("q=%23")).not.toHaveProperty("q");
  });

  test("lo tecleado se confirma ya normalizado (la URL guarda \"01850\")", () => {
    expect(normalizeServerTableSearch(operationsQuotesTable, "  #01850 ")).toBe("01850");
    expect(normalizeServerTableSearch(quotesTable, "#01850")).toBe("01850");
    expect(normalizeServerTableSearch(quotesTable, "OC-77")).toBe("OC-77");
  });

  test("la moneda de la URL se normaliza a mayúsculas", () => {
    expect(apiParamsFor("moneda=mxn&rango_importe=hasta-10k")).toMatchObject({
      moneda: "MXN",
      importe_sin_iva_max: "10000",
    });
    const url = new URLSearchParams("moneda=mxn");
    expect(
      canonicalServerTableQuery(operationsQuotesDefinitionFor(url.get("moneda")), url).toString(),
    ).toBe("moneda=MXN");
    expect(monedaParam.parse("sin_moneda")).toBe("sin_moneda");
  });

  test("la página se traduce a limit/offset", () => {
    expect(apiParamsFor("page=3&page_size=50")).toEqual({ limit: 50, offset: 100 });
  });
});

test.describe("rango de importe solo con UNA moneda real", () => {
  test("con moneda: se traduce a importe_sin_iva_min/max", () => {
    expect(apiParamsFor("moneda=MXN&rango_importe=10k-100k")).toMatchObject({
      moneda: "MXN",
      importe_sin_iva_min: "10000",
      importe_sin_iva_max: "100000",
    });
    expect(apiParamsFor("moneda=USD&rango_importe=hasta-10k")).toMatchObject({
      importe_sin_iva_max: "10000",
    });
  });

  test("sin moneda o con sin_moneda: no se envía", () => {
    for (const query of [
      "rango_importe=mas-100k",
      "moneda=sin_moneda&rango_importe=mas-100k",
      "moneda=&rango_importe=mas-100k",
    ]) {
      const params = apiParamsFor(query);
      expect(params).not.toHaveProperty("importe_sin_iva_min");
      expect(params).not.toHaveProperty("rango_importe");
    }
  });

  test("sin moneda tampoco cuenta como criterio: la URL canónica lo borra", () => {
    const url = new URLSearchParams("rango_importe=mas-100k&q=abc&from=x");
    const definition = operationsQuotesDefinitionFor(url.get("moneda"));
    expect(definition).toBe(operationsQuotesTableWithoutAmountRange);
    expect(readServerTableState(definition, (key) => url.get(key)).filters).toEqual({});
    expect(canonicalServerTableQuery(definition, url).toString()).toBe("from=x&q=abc");
  });

  test("con una moneda la URL lo conserva, y al cambiar a otra moneda también", () => {
    expect(operationsQuotesDefinitionFor("MXN")).toBe(operationsQuotesTable);
    for (const moneda of ["MXN", "USD"]) {
      const url = new URLSearchParams(`moneda=${moneda}&rango_importe=mas-100k`);
      const canonical = canonicalServerTableQuery(operationsQuotesDefinitionFor(moneda), url);
      expect(canonical.get("rango_importe")).toBe("mas-100k");
    }
  });

  test("toOperationsQuotesApiParams lo descarta aunque llegue armado a mano", () => {
    expect(toOperationsQuotesApiParams({ rango_importe: "mas-100k" })).toEqual({});
    expect(
      toOperationsQuotesApiParams({ moneda: "sin_moneda", rango_importe: "mas-100k" }),
    ).toEqual({ moneda: "sin_moneda" });
  });

  test("isSingleCurrency y el códec de moneda", () => {
    expect(isSingleCurrency("MXN")).toBe(true);
    expect(isSingleCurrency("sin_moneda")).toBe(false);
    expect(isSingleCurrency("")).toBe(false);
    expect(isSingleCurrency(undefined)).toBe(false);
    expect(isSingleCurrency("PESOS")).toBe(false);
    expect(monedaParam.parse("usd")).toBe("USD");
    expect(monedaParam.parse("U$D")).toBeNull();
  });
});

test.describe("escritura en caché tras una acción (EC-927)", () => {
  const row = (id: number, estatus = 2): OperationsQuote =>
    ({
      id,
      estatus,
      estatus_label: "EN REVISION",
      autorizada_at: null,
      cambios_solicitados_at: null,
      updated_at: "2026-12-01T10:00:00-06:00",
      motivo_rechazo: null,
      pedido_id: null,
      pedido_folio: null,
      importe_sin_iva: 1000,
    }) as OperationsQuote;

  const page = (rows: OperationsQuote[]) => ({
    count: rows.length,
    next: null,
    previous: null,
    results: rows,
  });

  const authorized: OperationsQuoteActionResponse = {
    cotizacion: {
      id: 7,
      estatus: 3,
      autorizada_at: "2026-12-09T12:00:00-06:00",
      cambios_solicitados_at: null,
      updated_at: "2026-12-09T12:00:00-06:00",
      motivo_rechazo: null,
    },
    pedido: { id: 99, folio: "P-00099" },
  };

  test("escribe la fila en el listado completo y en cada página/filtro que la tenga", async () => {
    const client = new QueryClient();
    const kpis = { total: 3 };
    const opciones = { cliente: [], vendedor: [], moneda: [] };
    client.setQueryData(["operations-quotes"], [row(7), row(8)]);
    client.setQueryData(["operations-quotes", "list", { limit: 20, offset: 0 }], page([row(7), row(8)]));
    client.setQueryData(["operations-quotes", "list", { moneda: "MXN", limit: 20, offset: 0 }], page([row(7)]));
    client.setQueryData(["operations-quotes", "list", { estatus: "5", limit: 20, offset: 0 }], page([row(8, 5)]));
    client.setQueryData(["operations-quotes", "kpis"], kpis);
    client.setQueryData(["operations-quotes", "opciones"], opciones);

    await writeOperationsQuoteActionResult(client, authorized);

    const full = client.getQueryData<OperationsQuote[]>(["operations-quotes"]);
    expect(full?.[0]).toMatchObject({
      id: 7,
      estatus: 3,
      estatus_label: "Autorizada",
      autorizada_at: "2026-12-09T12:00:00-06:00",
      pedido_id: 99,
      pedido_folio: "P-00099",
      importe_sin_iva: 1000,
    });
    expect(full?.[1]).toEqual(row(8));
    for (const params of [{ limit: 20, offset: 0 }, { moneda: "MXN", limit: 20, offset: 0 }]) {
      const cached = client.getQueryData<{ count: number; results: OperationsQuote[] }>([
        "operations-quotes",
        "list",
        params,
      ]);
      expect(cached?.results[0]).toMatchObject({ id: 7, estatus: 3, pedido_id: 99 });
      expect(cached?.count).toBe(cached?.results.length);
    }
    // Sin esa fila, sin filas (KPIs, opciones): intactos, misma referencia.
    expect(
      client.getQueryData(["operations-quotes", "list", { estatus: "5", limit: 20, offset: 0 }]),
    ).toEqual(page([row(8, 5)]));
    expect(client.getQueryData(["operations-quotes", "kpis"])).toBe(kpis);
    expect(client.getQueryData(["operations-quotes", "opciones"])).toBe(opciones);
  });

  test("rechazo: escribe el motivo; una respuesta sin id válido no escribe nada", async () => {
    const client = new QueryClient();
    client.setQueryData(["operations-quotes", "list", {}], page([row(7)]));
    await writeOperationsQuoteActionResult(client, {
      cotizacion: { ...authorized.cotizacion, estatus: 4, autorizada_at: null, motivo_rechazo: "Precio" },
    });
    expect(
      client.getQueryData<{ results: OperationsQuote[] }>(["operations-quotes", "list", {}])
        ?.results[0],
    ).toMatchObject({ estatus: 4, motivo_rechazo: "Precio", pedido_id: null });

    const before = client.getQueryData(["operations-quotes", "list", {}]);
    await writeOperationsQuoteActionResult(client, {
      cotizacion: { ...authorized.cotizacion, id: 0 },
    });
    expect(client.getQueryData(["operations-quotes", "list", {}])).toBe(before);
  });
});

test.describe("opciones de los encabezados desde opciones/", () => {
  test("cliente: Sin cliente arriba y homónimos con su id", () => {
    expect(
      buildQuoteClienteFilterOptions([
        { value: 21, label: "LAZZAR" },
        { value: 115, label: "LAZZAR" },
        { value: 1, label: "ABARROTES ABEJA" },
        { value: "sin_cliente", label: "Sin cliente" },
      ]),
    ).toEqual([
      { value: "sin_cliente", label: "Sin cliente" },
      { value: "21", label: "LAZZAR (cliente #21)" },
      { value: "115", label: "LAZZAR (cliente #115)" },
      { value: "1", label: "ABARROTES ABEJA" },
    ]);
  });

  test("vendedor: Sin vendedor arriba, homónimos con su id y etiqueta vacía rotulada", () => {
    expect(
      buildQuoteVendedorFilterOptions([
        { value: 3, label: "ANA LÓPEZ" },
        { value: 9, label: "ANA LÓPEZ" },
        { value: 4, label: " " },
        { value: "sin_vendedor", label: "Sin vendedor" },
      ]),
    ).toEqual([
      { value: "sin_vendedor", label: "Sin vendedor" },
      { value: "3", label: "ANA LÓPEZ (vendedor #3)" },
      { value: "9", label: "ANA LÓPEZ (vendedor #9)" },
      { value: "4", label: "Vendedor #4" },
    ]);
  });

  test("moneda: los códigos en el orden del backend y Sin moneda al final", () => {
    expect(
      buildQuoteMonedaFilterOptions([
        { value: "MXN", label: "MXN" },
        { value: "USD", label: "USD" },
        { value: "sin_moneda", label: "Sin moneda" },
      ]),
    ).toEqual([
      { value: "MXN", label: "MXN" },
      { value: "USD", label: "USD" },
      { value: "sin_moneda", label: "Sin moneda" },
    ]);
    expect(buildQuoteMonedaFilterOptions([])).toEqual([]);
  });
});

test.describe("montos antes de autorizar con la fila del listado", () => {
  test("la fila no trae anticipo/flete/seguros: solo un gran_total negativo da error", () => {
    expect(getListRowMontosError({ gran_total: "1160.00" })).toBeNull();
    expect(getListRowMontosError({ gran_total: "0.00" })).toBeNull();
    expect(getListRowMontosError({ gran_total: "-1.00" })).toBe(
      "El anticipo no puede ser mayor al total",
    );
  });
});
