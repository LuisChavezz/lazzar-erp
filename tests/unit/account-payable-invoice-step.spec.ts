import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1013 / EC-1033: Paso 1 del alta manual de CxP con el componente REAL
 * (`AccountPayableInvoiceStep`). Solo se sustituyen los proveedores y la
 * consulta de facturas sin CxP (ya cruzadas por el servidor, `sin_cxp=true`),
 * controladas desde la prueba.
 */

const store = (name: string) => `
  var React = require("react");
  var listeners = new Set();
  window.__set_${name} = function (next) {
    window.__${name} = Object.assign({}, window.__${name}, next);
    listeners.forEach(function (l) { l(); });
  };
  exports.use = function () {
    return React.useSyncExternalStore(
      function (l) { listeners.add(l); return function () { listeners.delete(l); }; },
      function () { return window.__${name}; }
    );
  };
`;

const STUBS = {
  "@/src/features/suppliers/hooks/useSuppliers": `
    exports.useSuppliers = function () {
      return { suppliers: [{ id: 8, nombre: "PRUEBA" }], isLoading: false, isInitialError: false };
    };
  `,
  "@/src/features/accounts-payable/hooks/useFacturasProveedor": `${store("facturas")}
    exports.useFacturasProveedor = exports.use;`,
};

const HARNESS = `
  var React = window.__modules[0];
  var ReactDOMClient = window.__modules[1];
  var Theme = window.__modules[2].Theme;
  var Step = window.__modules[3].AccountPayableInvoiceStep;
  var h = React.createElement;

  var factura = function (id, folio) {
    return { id: id, folio: folio, estatus: "Registrada", proveedor: 8, proveedor_nombre: "PRUEBA",
      total: "1.00", moneda_codigo: "MXN", fecha_emision: "2026-11-26", fecha_vencimiento: null,
      oc: null, oc_folio: null, recepcion_folio: "" };
  };
  var read = { isLoading: false, isError: false, isInitialError: false, isFetching: false,
    isFetchedAfterMount: true, errorUpdatedAt: 0, dataUpdatedAt: 1, refetch: function () { return Promise.resolve(); } };
  window.__facturas = Object.assign({ facturasProveedor: [factura(1264, "EC950"), factura(1300, "OTRA")] }, read);
  window.__continued = null;

  function App() {
    var selection = React.useState({ proveedor: 0, factura: null });
    return h(Step, {
      selection: selection[0],
      onChange: selection[1],
      onContinue: function (f) { window.__continued = f.folio; },
    });
  }
  ReactDOMClient.createRoot(document.getElementById("root")).render(h(Theme, null, h(App)));
`;

const ORIGIN = "http://harness.test";
let script: string | undefined;

const mount = async (page: Page) => {
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@radix-ui/themes",
      "@/src/features/accounts-payable/components/AccountPayableInvoiceStep",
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
  await page.locator("select").selectOption("8");
};

const set = (page: Page, name: "facturas", next: object) =>
  page.evaluate(
    ([key, value]) => (window as unknown as Record<string, (v: object) => void>)[`__set_${key}`](value),
    [name, next] as const,
  );
const continuar = (page: Page) => page.getByRole("button", { name: "Continuar", exact: true });
const continued = (page: Page) => page.evaluate(() => (window as unknown as { __continued: string | null }).__continued);

test.describe("Paso 1 de la CxP faltante", () => {
  test("ofrece tal cual las facturas que devuelve el servidor", async ({ page }) => {
    await mount(page);
    await expect(page.getByText("EC950")).toBeVisible();
    await expect(page.getByText("OTRA")).toBeVisible();
  });

  test("sin facturas, un solo mensaje", async ({ page }) => {
    await mount(page);
    await set(page, "facturas", { facturasProveedor: [], dataUpdatedAt: 9 });
    await expect(
      page.getByText("Este proveedor no tiene facturas registradas sin cuenta por pagar."),
    ).toBeVisible();
  });

  test("mientras se releen las facturas al abrir no avanza; al llegar, sí", async ({ page }) => {
    await mount(page);
    await set(page, "facturas", { isFetchedAfterMount: false, isFetching: true });
    await page.getByText("EC950").click();
    await expect(page.getByText("Actualizando las facturas...")).toBeVisible();
    await expect(continuar(page)).toBeDisabled();

    await set(page, "facturas", { isFetchedAfterMount: true, isFetching: false });
    await continuar(page).click();
    expect(await continued(page)).toBe("EC950");
  });

  test("si la elegida ya tiene CxP tras la relectura, no avanza y lo dice", async ({ page }) => {
    await mount(page);
    await page.getByText("EC950").click();
    // El servidor ya no la devuelve: su CxP se generó en otra pantalla.
    await set(page, "facturas", {
      facturasProveedor: [
        { id: 1300, folio: "OTRA", estatus: "Registrada", proveedor: 8, proveedor_nombre: "PRUEBA",
          total: "1.00", moneda_codigo: "MXN", fecha_emision: "2026-11-26", fecha_vencimiento: null,
          oc: null, oc_folio: null, recepcion_folio: "" },
      ],
      dataUpdatedAt: 9,
    });
    await expect(page.getByText(/EC950 ya no está disponible/)).toBeVisible();
    await expect(continuar(page)).toBeDisabled();
  });
});
