import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1012: Paso 1 del alta de nota de crédito con la lista de CxC REAL del
 * componente (`CreditNoteCreateWizard` + `CreditNoteInvoiceStep`). Solo se
 * sustituyen la consulta de CxC (controlada desde la prueba), la lectura de la
 * factura (en curso: no bloquea el borrador) y el Paso 2, que pinta la fila que
 * recibió.
 */

const STUBS = {
  "@/src/features/accounts-receivable/hooks/useCuentasPorCobrar": `
    var React = require("react");
    var listeners = new Set();
    window.__setCxc = function (next) {
      window.__cxc = Object.assign({}, window.__cxc, next);
      listeners.forEach(function (l) { l(); });
    };
    exports.useCuentasPorCobrar = function () {
      return React.useSyncExternalStore(
        function (l) { listeners.add(l); return function () { listeners.delete(l); }; },
        function () { return window.__cxc; }
      );
    };
  `,
  "@/src/features/credit-notes/hooks/useCreditNoteInvoice": `
    exports.useCreditNoteInvoice = function (id) {
      return { hasInvoice: id !== null, invoice: undefined, isFetching: id !== null,
        isFetchedAfterMount: false, isInitialError: false, definitiveError: null,
        refetch: function () {} };
    };
  `,
  "@/src/features/credit-notes/components/CreditNoteForm": `
    var React = require("react");
    exports.__esModule = true;
    exports.default = function (props) {
      return React.createElement("div", null,
        React.createElement("p", { "data-testid": "paso-2" }, "Saldo en el Paso 2: " + props.cuenta.saldo),
        React.createElement("button", { type: "button", onClick: props.onBack }, "Regresar"));
    };
  `,
};

const HARNESS = `
  var React = window.__modules[0];
  var ReactDOMClient = window.__modules[1];
  var Theme = window.__modules[2].Theme;
  var Wizard = window.__modules[3].CreditNoteCreateWizard;
  var h = React.createElement;

  var cuenta = function (saldo) {
    return { id: 227, factura_id: 492, factura_folio: "F-00096", cliente: 16, cliente_nombre: "Tester I",
      moneda_codigo: "MXN", saldo: saldo, total: "116.00", estatus: "Pendiente", fecha_vencimiento: null,
      cobrable: true, factura_cfdi_cancelado: false, factura_cfdi_cancelacion_solicitada: false,
      factura_cfdi_pendiente: false, motivo_no_cobrable: null };
  };
  window.__cuenta = cuenta;
  window.__cxc = { cuentas: [cuenta("116.00")], isLoading: false, isInitialError: false,
    isFetchedAfterMount: true, errorUpdatedAt: 0, dataUpdatedAt: 1, isFetching: false,
    refetch: function () { return Promise.resolve(); } };

  function App() {
    var step = React.useState("step-1");
    var lock = React.useRef(false);
    // Sin alta pendiente (EC-1110): el Paso 1 avanza como siempre.
    var pendingCreate = { isBlocked: false, isRetrying: false, lastAttempt: null, hint: null,
      retry: function () { return Promise.resolve("pending"); } };
    return h(Wizard, { currentStep: step[0], goToStep: step[1], submitLockRef: lock,
      pendingCreate: pendingCreate, onCreated: function () {} });
  }
  ReactDOMClient.createRoot(document.getElementById("root")).render(h(Theme, null, h(App)));
`;

const ORIGIN = "http://harness.test";
let script: string | undefined;

const mount = async (page: Page) => {
  script ??= bundleForBrowser(
    ["react", "react-dom/client", "@radix-ui/themes", "@/src/features/credit-notes/components/CreditNoteCreateDialog"],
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
  await page.getByText("F-00096").click();
};

const continuar = (page: Page) => page.getByRole("button", { name: "Continuar" });

test.describe("Paso 1 de la nota de crédito", () => {
  test("con la lista al día, avanza", async ({ page }) => {
    await mount(page);
    await expect(continuar(page)).toBeEnabled();
  });

  test("si el refresco de la lista falla, no avanza", async ({ page }) => {
    await mount(page);
    await page.evaluate(() =>
      (window as unknown as { __setCxc: (v: object) => void }).__setCxc({ errorUpdatedAt: 5 }),
    );
    await expect(page.getByText("No se pudieron cargar las facturas por cobrar")).toBeVisible();
    await expect(continuar(page)).toBeDisabled();
  });

  test("el saldo refrescado es el que llega al Paso 2", async ({ page }) => {
    await mount(page);
    await page.evaluate(() => {
      const w = window as unknown as { __setCxc: (v: object) => void; __cuenta: (s: string) => object };
      w.__setCxc({ cuentas: [w.__cuenta("50.00")], dataUpdatedAt: 9 });
    });
    await continuar(page).click();
    await expect(page.getByTestId("paso-2")).toHaveText("Saldo en el Paso 2: 50.00");
  });

  test("si la elegida ya no está en la lista, no avanza y lo dice", async ({ page }) => {
    await mount(page);
    await page.evaluate(() =>
      (window as unknown as { __setCxc: (v: object) => void }).__setCxc({ cuentas: [], dataUpdatedAt: 9 }),
    );
    await expect(page.getByText(/F-00096 ya no aparece/)).toBeVisible();
    await expect(continuar(page)).toBeDisabled();
  });
});
