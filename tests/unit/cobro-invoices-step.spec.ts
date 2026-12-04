import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1013: Paso 1 del alta de cobro con el componente REAL
 * (`CobroCreateWizard` + `CobroInvoicesStep`). Solo se sustituyen la sesión,
 * los clientes, la consulta de CxC (controlada desde la prueba) y el Paso 2,
 * que pinta lo que recibió.
 */

const STUBS = {
  "next-auth/react": `
    exports.useSession = function () {
      return { data: { user: { role: "admin", permissions: [] } }, status: "authenticated" };
    };
  `,
  "@/src/features/accounting-customers/hooks/useAccountingCustomers": `
    exports.useAccountingCustomers = function () {
      return { customers: [{ id: 16, nombre: "Tester I", razon_social: "Prueba", rfc: "", correo: "", activo: true }],
        isLoading: false, isInitialError: false, hasLoaded: true, refetch: function () {} };
    };
  `,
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
  "@/src/features/collections/components/CreateCobroForm": `
    var React = require("react");
    exports.CreateCobroForm = function (props) {
      return React.createElement("p", { "data-testid": "paso-2" },
        "Facturas: " + props.create.cuentas.map(function (c) { return c.factura_folio + "=" + c.saldo; }).join(", "));
    };
  `,
};

const HARNESS = `
  var React = window.__modules[0];
  var ReactDOMClient = window.__modules[1];
  var Theme = window.__modules[2].Theme;
  var Wizard = window.__modules[3].CobroCreateWizard;
  var h = React.createElement;

  window.__row = function (id, folio, saldo, monedaId, monedaCodigo) {
    return { id: id, factura_id: id + 1000, factura_folio: folio, cliente: 16, cliente_nombre: "Tester I",
      saldo: saldo, total: saldo, moneda_id: monedaId, moneda_codigo: monedaCodigo, estatus: "Pendiente",
      fecha_vencimiento: null, cobrable: true, factura_cfdi_cancelado: false,
      factura_cfdi_cancelacion_solicitada: false, factura_cfdi_pendiente: false, motivo_no_cobrable: null };
  };
  window.__cxc = {
    cuentas: [
      window.__row(228, "F-97", "58.00", 1, "MXN"),
      window.__row(227, "F-96", "116.00", 1, "MXN"),
      window.__row(300, "F-USD", "10.00", 7, "USD"),
      window.__row(400, "F-AJENA", "5.00", null, null)
    ],
    isLoading: false, isInitialError: false, isFetchedAfterMount: true, errorUpdatedAt: 0, dataUpdatedAt: 1,
    isFetching: false, refetch: function () { return Promise.resolve(); } };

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
    ["react", "react-dom/client", "@radix-ui/themes", "@/src/features/collections/components/CobroCreateDialog"],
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
  await page.getByText("Seleccionar cliente...").click();
  await page.getByRole("button", { name: /Tester I/ }).click();
  await page.getByRole("button", { name: "Confirmar selección" }).click();
};

const setCxc = (page: Page, next: object) =>
  page.evaluate((value) => (window as unknown as { __setCxc: (v: object) => void }).__setCxc(value), next);
const setRows = (page: Page, rows: [number, string, string, number | null, string | null][]) =>
  page.evaluate((list) => {
    const w = window as unknown as { __setCxc: (v: object) => void; __row: (...args: unknown[]) => object };
    w.__setCxc({ cuentas: list.map((row) => w.__row(...row)), dataUpdatedAt: 9 });
  }, rows);

const row = (page: Page, folio: string) => page.getByRole("button", { name: new RegExp(`^${folio}`) });
const continuar = (page: Page) => page.getByRole("button", { name: "Continuar", exact: true });
const sinFacturas = (page: Page) => page.getByRole("button", { name: "Continuar sin facturas" });

test.describe("Paso 1 del cobro", () => {
  test("mientras se relee al abrir no avanza (ni sin facturas); al llegar, sí", async ({ page }) => {
    await mount(page);
    await setCxc(page, { isFetchedAfterMount: false, isFetching: true });
    await expect(sinFacturas(page)).toBeDisabled();
    await row(page, "F-97").click();
    await expect(page.getByText("Actualizando los saldos...")).toBeVisible();
    await expect(continuar(page)).toBeDisabled();

    await setRows(page, [[228, "F-97", "57.00", 1, "MXN"]]);
    await setCxc(page, { isFetchedAfterMount: true, isFetching: false });
    await continuar(page).click();
    await expect(page.getByTestId("paso-2")).toHaveText("Facturas: F-97=57.00");
  });

  test("una CxC sin moneda nunca se elige; la primera elegida fija la moneda", async ({ page }) => {
    await mount(page);
    await expect(row(page, "F-AJENA")).toContainText("no tiene moneda");
    await row(page, "F-AJENA").click({ force: true });
    await expect(page.getByText("Elige las facturas que cubre el cobro")).toBeVisible();
    await row(page, "F-97").click();
    await expect(row(page, "F-USD")).toContainText("Está en USD y el cobro ya quedó en MXN");
    await row(page, "F-USD").click({ force: true });
    await continuar(page).click();
    await expect(page.getByTestId("paso-2")).toHaveText("Facturas: F-97=58.00");
  });

  test("la primera CxC fija la sucursal; quitarla libera el candado (EC-1033)", async ({ page }) => {
    await mount(page);
    await page.evaluate(() => {
      const w = window as unknown as { __setCxc: (v: object) => void; __row: (...args: unknown[]) => object };
      const conSucursal = (base: object, id: number, nombre: string) =>
        Object.assign(base, { sucursal_id: id, sucursal_nombre: nombre, sucursal_codigo: null });
      w.__setCxc({
        cuentas: [
          conSucursal(w.__row(228, "F-97", "58.00", 1, "MXN"), 61, "Matriz"),
          conSucursal(w.__row(229, "F-NORTE", "20.00", 1, "MXN"), 62, "Norte"),
        ],
        dataUpdatedAt: 9,
      });
    });
    await row(page, "F-97").click();
    await expect(row(page, "F-NORTE")).toContainText(
      "Es de la sucursal Norte y el cobro ya quedó en Matriz: regístrala en otro cobro.",
    );
    await row(page, "F-NORTE").click({ force: true });
    await expect(page.getByText("1 factura elegida · MXN · Matriz")).toBeVisible();
    // Sin nada elegido no hay candado: la de Norte se puede elegir y fija la suya.
    await row(page, "F-97").click();
    await row(page, "F-NORTE").click();
    await expect(row(page, "F-97")).toContainText("el cobro ya quedó en Norte");
    await continuar(page).click();
    await expect(page.getByTestId("paso-2")).toHaveText("Facturas: F-NORTE=20.00");
  });

  test("si una elegida ya no aparece, no avanza hasta quitarla", async ({ page }) => {
    await mount(page);
    await row(page, "F-97").click();
    await row(page, "F-96").click();
    await setRows(page, [[227, "F-96", "116.00", 1, "MXN"]]);
    await expect(page.getByText(/F-97 ya no tiene saldo por cobrar/)).toBeVisible();
    await expect(continuar(page)).toBeDisabled();

    await page.getByRole("button", { name: "Quitar las que ya no aplican" }).click();
    await continuar(page).click();
    await expect(page.getByTestId("paso-2")).toHaveText("Facturas: F-96=116.00");
  });

  test("«Continuar sin facturas» solo sin nada elegido, y llega al Paso 2 sin líneas", async ({ page }) => {
    await mount(page);
    await row(page, "F-97").click();
    await expect(sinFacturas(page)).toBeDisabled();
    await row(page, "F-97").click();
    await sinFacturas(page).click();
    await expect(page.getByTestId("paso-2")).toHaveText("Facturas: ");
  });
});
