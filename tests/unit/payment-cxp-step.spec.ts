import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1013: Paso 1 del alta de pago con el componente REAL
 * (`PaymentCreateWizard` + `PaymentCxpStep`). Solo se sustituyen los
 * proveedores, la consulta de CxP (controlada desde la prueba) y el Paso 2, que
 * pinta lo que recibió.
 */

const STUBS = {
  "@/src/features/suppliers/hooks/useSuppliers": `
    exports.useSuppliers = function () {
      return { suppliers: [{ id: 8, nombre: "PRUEBA" }], isLoading: false, isInitialError: false };
    };
  `,
  "@/src/features/payments/hooks/useCuentasPorPagar": `
    var React = require("react");
    var listeners = new Set();
    window.__setCxp = function (next) {
      window.__cxp = Object.assign({}, window.__cxp, next);
      listeners.forEach(function (l) { l(); });
    };
    exports.useCuentasPorPagar = function () {
      return React.useSyncExternalStore(
        function (l) { listeners.add(l); return function () { listeners.delete(l); }; },
        function () { return window.__cxp; }
      );
    };
  `,
  "@/src/features/payments/components/PaymentForm": `
    var React = require("react");
    exports.__esModule = true;
    exports.default = function (props) {
      return React.createElement("p", { "data-testid": "paso-2" },
        props.seed.cuentas.map(function (c) { return c.factura_proveedor_folio + "=" + c.saldo; }).join(", "));
    };
  `,
};

const HARNESS = `
  var React = window.__modules[0];
  var ReactDOMClient = window.__modules[1];
  var Theme = window.__modules[2].Theme;
  var Wizard = window.__modules[3].PaymentCreateWizard;
  var h = React.createElement;

  window.__row = function (id, folio, saldo, monedaId, monedaCodigo) {
    return { id: id, factura_proveedor_folio: folio, saldo: saldo, moneda_id: monedaId,
      moneda_codigo: monedaCodigo, estatus: "Pendiente", fecha_vencimiento: null };
  };
  window.__cxp = {
    cuentasPorPagar: [
      window.__row(4, "QA-2", "500.00", 1, "MXN"),
      window.__row(13, "TEST-1", "221.01", 1, "MXN"),
      window.__row(20, "USD-1", "10.00", 7, "USD"),
      window.__row(30, "SIN-MONEDA", "5.00", null, null)
    ],
    isLoading: false, isError: false, isFetching: false, isFetchedAfterMount: true,
    refetch: function () { return Promise.resolve(); } };

  function App() {
    var step = React.useState("step-1");
    var lock = React.useRef(false);
    // Sin alta pendiente (EC-1030): la de la lista, que aquí no se monta.
    var pendingCreate = {
      isBlocked: false, isRetrying: false, lastAttempt: null,
      begin: function () { return null; }, markLost: function () {}, clear: function () {},
      retry: function () { return Promise.resolve("pending"); }
    };
    return h(Wizard, {
      currentStep: step[0], goToStep: step[1], submitLockRef: lock, pendingCreate: pendingCreate,
      onCreated: function () {}
    });
  }
  ReactDOMClient.createRoot(document.getElementById("root")).render(h(Theme, null, h(App)));
`;

const ORIGIN = "http://harness.test";
let script: string | undefined;

const mount = async (page: Page) => {
  script ??= bundleForBrowser(
    ["react", "react-dom/client", "@radix-ui/themes", "@/src/features/payments/components/PaymentCreateDialog"],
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

const setCxp = (page: Page, next: object) =>
  page.evaluate((value) => (window as unknown as { __setCxp: (v: object) => void }).__setCxp(value), next);
const setRows = (page: Page, rows: [number, string, string, number | null, string | null][]) =>
  page.evaluate((list) => {
    const w = window as unknown as {
      __setCxp: (v: object) => void;
      __row: (...args: unknown[]) => object;
    };
    w.__setCxp({ cuentasPorPagar: list.map((row) => w.__row(...row)) });
  }, rows);

const row = (page: Page, folio: string) => page.getByRole("button", { name: new RegExp(folio) });
const continuar = (page: Page) => page.getByRole("button", { name: "Continuar", exact: true });

test.describe("Paso 1 del pago", () => {
  test("mientras se relee al abrir no avanza; al llegar, sí, con el saldo nuevo", async ({ page }) => {
    await mount(page);
    await setCxp(page, { isFetchedAfterMount: false, isFetching: true });
    await row(page, "QA-2").click();
    await expect(page.getByText("Actualizando los saldos...")).toBeVisible();
    await expect(continuar(page)).toBeDisabled();

    await setRows(page, [[4, "QA-2", "300.00", 1, "MXN"]]);
    await setCxp(page, { isFetchedAfterMount: true, isFetching: false });
    await expect(continuar(page)).toBeEnabled();
    await continuar(page).click();
    await expect(page.getByTestId("paso-2")).toHaveText("QA-2=300.00");
  });

  test("la primera CxP fija la moneda; las de otra moneda y las sin moneda no se eligen", async ({ page }) => {
    await mount(page);
    // Sin moneda: deshabilitada desde el inicio.
    await expect(row(page, "SIN-MONEDA")).toContainText("no tiene moneda");
    await row(page, "QA-2").click();
    await expect(row(page, "USD-1")).toContainText("Está en USD y el pago ya quedó en MXN");
    // La fila ignora el clic (aria-disabled): no entra al pago.
    await row(page, "USD-1").click({ force: true });
    await row(page, "TEST-1").click();
    await continuar(page).click();
    await expect(page.getByTestId("paso-2")).toHaveText("QA-2=500.00, TEST-1=221.01");
  });

  test("la primera CxP fija la sucursal; las de otra no se eligen (EC-1033)", async ({ page }) => {
    await mount(page);
    await page.evaluate(() => {
      const w = window as unknown as {
        __setCxp: (v: object) => void;
        __row: (...args: unknown[]) => object;
      };
      const conSucursal = (base: object, id: number, nombre: string) =>
        Object.assign(base, { sucursal_id: id, sucursal_nombre: nombre, sucursal_codigo: null });
      w.__setCxp({
        cuentasPorPagar: [
          conSucursal(w.__row(4, "QA-2", "500.00", 1, "MXN"), 61, "Matriz"),
          conSucursal(w.__row(13, "TEST-1", "221.01", 1, "MXN"), 61, "Matriz"),
          conSucursal(w.__row(21, "NORTE-1", "10.00", 1, "MXN"), 62, "Norte"),
        ],
      });
    });
    await row(page, "QA-2").click();
    await expect(row(page, "NORTE-1")).toContainText(
      "Es de la sucursal Norte y el pago ya quedó en Matriz: regístrala en otro pago.",
    );
    await row(page, "NORTE-1").click({ force: true });
    await row(page, "TEST-1").click();
    await expect(page.getByText("2 facturas elegidas · MXN · Matriz")).toBeVisible();
    await continuar(page).click();
    await expect(page.getByTestId("paso-2")).toHaveText("QA-2=500.00, TEST-1=221.01");
  });

  test("si una elegida ya no aparece, no avanza hasta quitarla", async ({ page }) => {
    await mount(page);
    await row(page, "QA-2").click();
    await row(page, "TEST-1").click();
    await setRows(page, [[13, "TEST-1", "221.01", 1, "MXN"]]);
    await expect(page.getByText(/QA-2 ya no tiene saldo por pagar/)).toBeVisible();
    await expect(continuar(page)).toBeDisabled();

    await page.getByRole("button", { name: "Quitar las que ya no aparecen" }).click();
    await expect(page.getByText(/ya no tiene saldo/)).toHaveCount(0);
    await continuar(page).click();
    await expect(page.getByTestId("paso-2")).toHaveText("TEST-1=221.01");
  });
});
