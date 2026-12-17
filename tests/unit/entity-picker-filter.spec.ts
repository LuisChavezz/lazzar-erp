import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1140: filtros Cliente y Vendedor de `DocumentListFilters` con selector en
 * el servidor. Se montan los componentes REALES (`CustomerFilterPicker`,
 * `SellerFilterPicker`, con sus hooks, el diálogo y la barra); solo se
 * sustituye `v1_api`, que responde los selectores desde datos fijos y anota
 * cada petición en `window.__requests`.
 */

const STUBS = {
  "@/src/api/v1.api": `
    var CUSTOMERS = [
      { id: 2, nombre: "BETA", razon_social: "Beta SA", rfc: "BET010101AAA", clave: null, activo: true },
      { id: 5, nombre: "ACME", razon_social: "Acme SA", rfc: "ACM010101AAA", clave: "C5", activo: false },
    ];
    var USERS = [
      { id: 8, nombre_completo: "Ana Ruiz", activo: true },
      { id: 9, nombre_completo: "Beto Paz", activo: false },
    ];
    window.__requests = [];
    exports.v1_api = {
      get: function (url, config) {
        var params = (config && config.params) || {};
        window.__requests.push([url, params]);
        var rows = url === "/terceros/clientes/selector/" ? CUSTOMERS : USERS;
        var results = params.ids
          ? rows.filter(function (row) { return String(params.ids).split(",").indexOf(String(row.id)) >= 0; })
          : rows.filter(function (row) {
              var label = (row.nombre || row.nombre_completo).toLowerCase();
              return !params.q || label.indexOf(String(params.q).toLowerCase()) >= 0;
            });
        return Promise.resolve({ data: { count: results.length, next: null, previous: null, results: results } });
      },
    };
  `,
};

/** La barra con estado propio; `__calls` registra los cambios que publica. */
const HARNESS = `
  var React = window.__modules[0];
  var ReactDOMClient = window.__modules[1];
  var Theme = window.__modules[2].Theme;
  var RQ = window.__modules[3];
  var Filters = window.__modules[4].DocumentListFilters;
  var CustomerFilterPicker = window.__modules[5].CustomerFilterPicker;
  var SellerFilterPicker = window.__modules[6].SellerFilterPicker;
  var h = React.createElement;
  window.__calls = [];
  window.__mount = function (initial) {
    var client = new RQ.QueryClient({ defaultOptions: { queries: { retry: false } } });
    function App() {
      var state = React.useState(initial);
      var filters = state[0];
      var set = function (key) {
        return function (value) {
          window.__calls.push([key, value === undefined ? null : value]);
          state[1](function (current) {
            var next = Object.assign({}, current);
            if (value === undefined) delete next[key]; else next[key] = value;
            return next;
          });
        };
      };
      return h(Filters, {
        tercero: { name: "cliente", value: filters.cliente, onChange: set("cliente"), picker: CustomerFilterPicker },
        responsable: { name: "vendedor", value: filters.vendedor, onChange: set("vendedor"), picker: SellerFilterPicker },
        hasActiveFilters: Object.keys(filters).length > 0,
        onClear: function () { window.__calls.push(["clear"]); state[1]({}); }
      });
    }
    ReactDOMClient.createRoot(document.getElementById("root")).render(
      h(RQ.QueryClientProvider, { client: client }, h(Theme, null, h(App)))
    );
  };
`;

type Filters = { cliente?: number; vendedor?: number };
interface HarnessWindow {
  __mount: (filters: Filters) => void;
  __calls: unknown[][];
  __requests: [string, Record<string, unknown>][];
}

const ORIGIN = "http://harness.test";
let script: string | undefined;

const mount = async (page: Page, filters: Filters = {}) => {
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@radix-ui/themes",
      "@tanstack/react-query",
      "@/src/components/DocumentListFilters",
      "@/src/features/customers/components/CustomerFilterPicker",
      "@/src/features/users/components/SellerFilterPicker",
    ],
    { aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" }, stubs: STUBS },
  );
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${inline(
    script,
  )}${inline(HARNESS)}</body></html>`;
  await page.route(`${ORIGIN}/**`, (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
  await page.goto(`${ORIGIN}/`);
  await page.evaluate((f) => (window as unknown as HarnessWindow).__mount(f), filters);
};

const calls = (page: Page) => page.evaluate(() => (window as unknown as HarnessWindow).__calls);
const requests = (page: Page) => page.evaluate(() => (window as unknown as HarnessWindow).__requests);
const customerField = (page: Page) => page.getByRole("button", { name: /^Cliente / });
const sellerField = (page: Page) => page.getByRole("button", { name: /^Vendedor / });

test.describe("filtros Cliente y Vendedor con selector en el servidor", () => {
  test("sin filtro dicen «Todos», no resuelven nada ni ofrecen quitarlo", async ({ page }) => {
    await mount(page);
    await expect(customerField(page)).toHaveAccessibleName("Cliente Todos los clientes");
    await expect(sellerField(page)).toHaveAccessibleName("Vendedor Todos los vendedores");
    await expect(page.getByRole("button", { name: /Quitar filtro/ })).toHaveCount(0);
    expect(await requests(page)).toEqual([]);
  });

  test("el valor aplicado se resuelve con ids, también dado de baja", async ({ page }) => {
    await mount(page, { cliente: 5, vendedor: 9 });
    await expect(customerField(page)).toHaveAccessibleName("Cliente ACME");
    await expect(customerField(page)).toContainText("Inactivo");
    await expect(sellerField(page)).toHaveAccessibleName("Vendedor Beto Paz");
    await expect(sellerField(page)).toContainText("Inactivo");
    expect(await requests(page)).toEqual(
      expect.arrayContaining([
        ["/terceros/clientes/selector/", { ids: "5" }],
        ["/usuarios/selector/", { ids: "9" }],
      ]),
    );
  });

  test("un id que no se resuelve se muestra con su texto de respaldo", async ({ page }) => {
    await mount(page, { cliente: 99 });
    await expect(customerField(page)).toHaveAccessibleName("Cliente Cliente #99");
    await expect(customerField(page)).toBeEnabled();
  });

  test("el selector busca con activo=todos y aplica lo confirmado", async ({ page }) => {
    await mount(page, { cliente: 5 });
    await expect(customerField(page)).toHaveAccessibleName("Cliente ACME");
    await customerField(page).click();
    // Lo aplicado va fijo arriba; se elige otro y se confirma.
    await page.getByRole("button", { name: /BETA/ }).click();
    await page.getByRole("button", { name: "Confirmar selección" }).click();
    await expect(customerField(page)).toHaveAccessibleName("Cliente BETA");
    expect(await calls(page)).toEqual([["cliente", 2]]);
    expect(await requests(page)).toContainEqual(["/terceros/clientes/selector/", { activo: "todos", limit: 50 }]);
  });

  test("el selector de vendedores pide es_vendedor=true con activo=todos", async ({ page }) => {
    await mount(page);
    await sellerField(page).click();
    await page.getByRole("button", { name: /Ana Ruiz/ }).click();
    await page.getByRole("button", { name: "Confirmar selección" }).click();
    await expect(sellerField(page)).toHaveAccessibleName("Vendedor Ana Ruiz");
    expect(await calls(page)).toEqual([["vendedor", 8]]);
    expect(await requests(page)).toContainEqual([
      "/usuarios/selector/",
      { activo: "todos", es_vendedor: true, limit: 50 },
    ]);
  });

  test("cancelar el selector no cambia el filtro", async ({ page }) => {
    await mount(page);
    await customerField(page).click();
    await page.getByRole("button", { name: /BETA/ }).click();
    await page.getByRole("button", { name: "Cancelar" }).click();
    await expect(customerField(page)).toHaveAccessibleName("Cliente Todos los clientes");
    expect(await calls(page)).toEqual([]);
  });

  test("«Quitar filtro» vuelve a «Todos»", async ({ page }) => {
    await mount(page, { cliente: 5 });
    await expect(customerField(page)).toHaveAccessibleName("Cliente ACME");
    await page.getByRole("button", { name: "Quitar filtro de cliente" }).click();
    await expect(customerField(page)).toHaveAccessibleName("Cliente Todos los clientes");
    await expect(page.getByRole("button", { name: /Quitar filtro/ })).toHaveCount(0);
    expect(await calls(page)).toEqual([["cliente", null]]);
  });
});
