import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1145 con las listas REALES montadas en Chromium (Pedidos programados, Mesa ›
 * Pedidos, Compras › Pedidos y Mis pedidos): encabezados deshabilitados con su
 * motivo, lo que llega al backend y la limpieza de la URL cuando se conoce el
 * permiso de importes. Solo se sustituyen el cliente HTTP, la navegación y la
 * sesión.
 */

const STUBS = {
  "next/link": `exports.__esModule = true; exports.default = "a";`,
  "next/navigation": `
    var React = require("react");
    var listeners = new Set();
    var replace = history.replaceState.bind(history);
    history.replaceState = function () {
      replace.apply(null, arguments);
      listeners.forEach(function (listener) { listener(); });
    };
    var last = { search: null, params: null };
    exports.usePathname = function () { return location.pathname; };
    exports.useRouter = function () { return { push: function () {} }; };
    exports.useSearchParams = function () {
      return React.useSyncExternalStore(
        function (listener) { listeners.add(listener); return function () { listeners.delete(listener); }; },
        function () {
          if (last.search !== location.search) {
            last = { search: location.search, params: new URLSearchParams(location.search) };
          }
          return last.params;
        }
      );
    };
  `,
  "next-auth/react": `
    var session = { data: { user: { id: "4", role: "admin", permissions: [] } }, status: "authenticated" };
    exports.useSession = function () { return session; };
  `,
  "@/src/features/auth/components/SessionRecoveryProvider": `
    exports.useSessionRecovery = function () { return { phase: "idle" }; };
  `,
  "@/src/api/v1.api": `
    exports.v1_api = {
      get: function (url, config) { return window.__http(url, (config && config.params) || {}); }
    };
  `,
  // Los diálogos de las acciones de Mesa no participan.
  "@/src/features/orders/components/PedidoProgramacionDialog": `exports.PedidoProgramacionDialog = function () { return null; };`,
  "@/src/features/orders/components/PedidoCancelDialog": `exports.PedidoCancelDialog = function () { return null; };`,
  "@/src/features/orders/components/PedidoRetenerDialog": `exports.PedidoRetenerDialog = function () { return null; };`,
  "@/src/features/orders/components/PedidoLiberarDialog": `exports.PedidoLiberarDialog = function () { return null; };`,
  "@/src/features/orders/hooks/useProcurementOrderCsvExport": `exports.useProcurementOrderCsvExport = function () {};`,
  "@/src/features/orders/hooks/useProcurementOrderPdfExport": `exports.useProcurementOrderPdfExport = function () {};`,
};

/**
 * `__flag` es `puede_ver_importes`; con `__hold`, las respuestas que lo traen se
 * retienen hasta `__release()`. `__lists` anota los parámetros de cada lista.
 */
const HARNESS = `
  var React = window.__modules[0];
  var Query = window.__modules[2];
  var h = React.createElement;
  window.__lists = [];
  window.__waiting = [];
  var row = {
    id: 8, folio: "P-8", folio_consecutivo: 8, oc: null, cliente: 7, cliente_id: 7,
    cliente_razon_social: "", cliente_nombre: "Taller Norte", subtotal: "878.00", gran_total: "1018.48",
    created_at: "2026-12-10T18:00:00Z", fecha_confirmacion: null, estatus: 3, estatus_display: "Autorizada",
    activo: true, moneda: 3, moneda_codigo: "USD", clasificacion: "A", clasificacion_display: null,
    fecha_entrega_min: null, fecha_entrega_max: null, total_parcialidades: 1, parcialidades: [],
    piezas: 5, piezas_programables: 5, piezas_muestra: 0, piezas_surtidas: 0, vendedor_nombre: null,
    retenido: false, motivo_retencion: null
  };
  var parcialidad = Object.assign({}, row, {
    id: "8-0", pedido_id: 8, indice: 0, destino: "EMBARQUE", cantidad: 5, comentarios: "", fecha: null,
    usuario_nombre: null, ultima_programacion: null, ultima_programacion_usuario: null
  });
  var sinCliente = Object.assign({}, parcialidad, { id: "9-0", pedido_id: 9, folio: "P-9", cliente_razon_social: null, cliente_nombre: "" });
  var visible = function (item) {
    if (window.__flag) return item;
    var copy = Object.assign({}, item);
    delete copy.subtotal; delete copy.gran_total;
    return copy;
  };
  var opciones = {
    cliente: [], vendedor: [], mes: [], mes_confirmacion: [], mes_entrega: [], mes_programacion: [],
    clasificacion: [], destino: [], moneda: [{ value: 3, label: "USD" }, { value: 5, label: "MXN (Peso)" }]
  };
  var withFlag = function (data) {
    var answer = { data: Object.assign({}, data, { puede_ver_importes: window.__flag }) };
    if (!window.__hold) return Promise.resolve(answer);
    return new Promise(function (resolve) { window.__waiting.push(function () { resolve(answer); }); });
  };
  window.__release = function () {
    window.__hold = false;
    window.__waiting.splice(0).forEach(function (resolve) { resolve(); });
  };
  window.__http = function (url, params) {
    if (/opciones\\/$/.test(url)) return /parcialidades/.test(url) ? withFlag(opciones) : Promise.resolve({ data: opciones });
    if (/kpis-mesa\\/$/.test(url)) return withFlag({ total: 1, confirmados: 0, por_confirmar: 1, cancelados: 0, por_moneda: [] });
    if (/kpis\\/$/.test(url)) return withFlag({});
    window.__lists.push(params);
    var results = /parcialidades/.test(url) ? [parcialidad, sinCliente] : [row];
    return Promise.resolve({ data: { count: results.length, total_pedidos: results.length, next: null, previous: null, results: results.map(visible) } });
  };
  var views = {
    programados: function () { return h(window.__modules[3].ScheduledOrdersPanel); },
    mesa: function () { return h(window.__modules[4].OperationsOrderPanel); },
    compras: function () { return h(window.__modules[5].OrderListView, { variant: "procurement", from: "procurement" }); },
    ventas: function () { return h(window.__modules[5].OrderListView, { variant: "sales", from: "sales" }); }
  };
  window.__modules[1].createRoot(document.getElementById("root")).render(
    h(Query.QueryClientProvider, { client: new Query.QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 900000 } } }) },
      h(window.__modules[6].Theme, null, views[window.__view]()))
  );
`;

type View = "programados" | "mesa" | "compras" | "ventas";
interface HarnessWindow {
  __lists: Record<string, string | number>[];
  __release: () => void;
}

let bundle = "";
const getBundle = () =>
  (bundle ||= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "@/src/features/operations/components/ScheduledOrdersPanel",
      "@/src/features/operations/components/OperationsOrderPanel",
      "@/src/features/orders/components/OrderListView",
      "@radix-ui/themes",
    ],
    {
      env: { NODE_ENV: "development" },
      aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" },
      stubs: STUBS,
    },
  ));

const openList = async (
  page: Page,
  view: View,
  query = "",
  { flag = true, hold = false }: { flag?: boolean; hold?: boolean } = {},
) => {
  const warnings: string[] = [];
  page.on("console", (message) => {
    if (message.text().includes("[DataTable]")) warnings.push(message.text());
  });
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.route("http://harness.test/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><div id='root'></div>" }),
  );
  await page.goto(`http://harness.test/lista${query}`);
  await page.evaluate(
    (config) => Object.assign(window, config),
    { __view: view, __flag: flag, __hold: hold },
  );
  await page.addScriptTag({ content: getBundle() });
  await page.addScriptTag({ content: HARNESS });
  await expect(page.getByText("P-8").first()).toBeVisible();
  return warnings;
};

const lastList = (page: Page) =>
  page.evaluate(() => (window as unknown as HarnessWindow).__lists.at(-1) ?? {});
const allLists = (page: Page) => page.evaluate(() => (window as unknown as HarnessWindow).__lists);
const search = (page: Page) => page.evaluate(() => location.search);
const header = (page: Page, title: string) =>
  page.locator("th").filter({ has: page.getByText(title, { exact: true }) });

const SORT_HINT = "Elige una moneda en la columna Moneda para ordenar por importe";
const RANGE_HINT = "Elige una moneda en la columna Moneda para filtrar por importe";

const LISTS = [
  { view: "programados", title: "Importe del pedido", range: "rango_subtotal", field: "subtotal", cell: "USD 878.00" },
  { view: "mesa", title: "Importe sin IVA", range: "rango_subtotal", field: "subtotal", cell: "USD 878.00" },
  { view: "compras", title: "Total", range: "rango_gran_total", field: "gran_total", cell: "USD 1,018.48" },
] as const;

for (const { view, title, range, field, cell } of LISTS) {
  test.describe(view, () => {
    test("sin moneda: rango y orden deshabilitados con motivo; al elegirla funcionan", async ({ page }) => {
      const warnings = await openList(page, view);
      const amount = header(page, title);
      await expect(amount).toHaveAttribute("title", SORT_HINT);
      await expect(amount).toHaveAttribute("aria-disabled", "true");
      await expect(amount).toHaveAttribute("tabindex", "0");
      await expect(amount.getByRole("button", { name: RANGE_HINT })).toHaveAttribute("aria-disabled", "true");
      await amount.getByText(title, { exact: true }).click();
      expect(await search(page)).toBe("");
      await expect(page.getByText(cell).first()).toBeVisible();

      await page.getByRole("button", { name: "Filtrar por moneda" }).click();
      await page.getByRole("menuitemradio", { name: "USD" }).click();
      await expect(amount).not.toHaveAttribute("aria-disabled", "true");
      await expect(amount).not.toHaveAttribute("title", SORT_HINT);
      await amount.getByText(title, { exact: true }).click();
      await amount.getByRole("button", { name: /^Filtrar por rango/ }).click();
      await page.getByRole("menuitemradio", { name: "Más de 100,000" }).click();
      await expect
        .poll(() => lastList(page))
        .toMatchObject({ moneda: "3", [`${field}_min`]: "100000", ordering: expect.stringContaining(field) });

      // Al quitar la moneda se van con ella, y ninguna petición los lleva solos.
      await page.getByRole("button", { name: /^Filtrar por moneda/ }).click();
      await page.getByRole("menuitemradio", { name: /^Tod/ }).click();
      await expect.poll(() => search(page)).toBe("");
      const loose = (await allLists(page)).filter(
        (params) =>
          params.moneda === undefined &&
          (String(params.ordering).includes(field) || `${field}_min` in params),
      );
      expect(loose).toEqual([]);
      expect(warnings).toEqual([]);
    });

    test("la URL no se limpia hasta conocer el permiso, y mientras no viajan importes", async ({ page }) => {
      const query = `?moneda=3&${range}=mas-100k&ordering=-${field}`;
      await openList(page, view, query, { hold: true });
      expect(await search(page)).toBe(query);
      const first = await lastList(page);
      expect(first).toMatchObject({ moneda: "3" });
      expect(first).not.toHaveProperty(`${field}_min`);
      expect(String(first.ordering)).not.toContain(field);

      await page.evaluate(() => (window as unknown as HarnessWindow).__release());
      await expect.poll(() => lastList(page)).toMatchObject({ moneda: "3", [`${field}_min`]: "100000" });
      expect(new URLSearchParams(await search(page)).get("ordering")).toBe(`-${field}`);
    });

    test("una URL con importes y moneda no entera se limpia y no llega al backend", async ({ page }) => {
      await openList(page, view, `?from=x&moneda=MXN&${range}=mas-100k&ordering=-${field}`);
      await expect(header(page, title)).toHaveAttribute("aria-disabled", "true");
      await expect.poll(() => search(page)).toBe("?from=x");
      for (const params of await allLists(page)) {
        expect(params).not.toHaveProperty("moneda");
        expect(params).not.toHaveProperty(`${field}_min`);
        expect(String(params.ordering)).not.toContain(field);
      }
    });

    test("sin permiso: sin columna de importe, con Moneda visible y filtrando", async ({ page }) => {
      await openList(page, view, `?${range}=mas-100k`, { flag: false });
      await expect.poll(() => search(page)).toBe("");
      await expect(header(page, title)).toHaveCount(0);
      await page.getByRole("button", { name: "Filtrar por moneda" }).click();
      await page.getByRole("menuitemradio", { name: "MXN (Peso)" }).click();
      await expect.poll(() => lastList(page)).toMatchObject({ moneda: "5" });
    });

    test("la columna Moneda va justo después del importe", async ({ page }) => {
      await openList(page, view);
      await expect(header(page, title)).toBeVisible();
      const titles = await page.locator("th").allInnerTexts();
      const index = titles.findIndex((text) => text.trim().toLowerCase() === title.toLowerCase());
      expect(titles[index + 1].trim().toLowerCase()).toBe("moneda");
    });
  });
}

// Si el catálogo de monedas falló al cargar, "Actualizar datos" debe volver a
// pedirlo: sin él no se puede elegir moneda. Mis pedidos no lo relee.
for (const { view, rereads } of [
  { view: "mesa", rereads: true },
  { view: "compras", rereads: true },
  { view: "ventas", rereads: false },
] as const) {
  test(`${view}: "Actualizar datos" ${rereads ? "también" : "no"} relee las opciones de los filtros`, async ({ page }) => {
    await openList(page, view);
    await page.evaluate(() => {
      const target = window as unknown as { __urls: string[]; __http: (url: string, params: unknown) => unknown };
      const http = target.__http;
      target.__urls = [];
      target.__http = (url, params) => {
        target.__urls.push(url);
        return http(url, params);
      };
    });
    await page.getByRole("button", { name: "Actualizar datos" }).click();
    const urls = () => page.evaluate(() => (window as unknown as { __urls: string[] }).__urls);
    await expect.poll(urls).toContain("/ventas/pedidos/");
    if (rereads) await expect.poll(urls).toContain("/ventas/pedidos/opciones/");
    else expect(await urls()).not.toContain("/ventas/pedidos/opciones/");
  });
}

test("programados: nombre del cliente sin razón social, «—» sin ninguno", async ({ page }) => {
  await openList(page, "programados");
  await expect(page.locator("tbody tr").filter({ hasText: "P-8" })).toContainText("Taller Norte");
  const titles = await page.locator("th").allInnerTexts();
  const index = titles.findIndex((text) => text.trim().toLowerCase() === "razón social");
  await expect(
    page.locator("tbody tr").filter({ hasText: "P-9" }).locator("td").nth(index),
  ).toHaveText("—");
});

test("Mis pedidos: ordena por importe sin moneda, sin columna Moneda y sin tocar la URL", async ({ page }) => {
  const query = "?ordering=-subtotal&moneda=MXN";
  await openList(page, "ventas", query);
  const amount = header(page, "Importe sin IVA");
  await expect(amount).toHaveAttribute("aria-sort", "descending");
  await expect(amount).not.toHaveAttribute("title", /.*/);
  await expect(header(page, "Moneda")).toHaveCount(0);
  expect(await search(page)).toBe(query);
  await expect.poll(() => lastList(page)).toMatchObject({ ordering: "-subtotal,-id", mis_pedidos: "true" });
  expect(await lastList(page)).not.toHaveProperty("moneda");
  await expect(page.getByText("878.00", { exact: true })).toBeVisible();
});
