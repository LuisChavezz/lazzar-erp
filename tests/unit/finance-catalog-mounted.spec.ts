import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1011: monta en Chromium la `AccountingCustomerList` y la `BankList`
 * REALES (hooks, tabla, diálogo y formulario reales), con las peticiones
 * sustituidas. Mismo arnés que `payment-list-queries.spec.ts`.
 * - Clientes: el estatus escribe y quita `?activo=false`, el parámetro viaja al
 *   servidor y la exportación solo sale con las filas de la vista vigente.
 * - Bancos: el diálogo de alta no se cierra mientras el envío está en curso, y
 *   un blur hacia «Cerrar» no pinta el error del campo.
 */

const COMMON_STUBS = {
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
    exports.useRouter = function () { return { push: function () {}, replace: function () {} }; };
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
  "@/src/features/auth/components/SessionRecoveryProvider": `
    exports.useSessionRecovery = function () { return { phase: "idle" }; };
  `,
  "@/src/utils/listPdfBlob": `
    exports.compactListPdfProps = function (options, rows) { return { title: options.title, rows: rows.length }; };
    exports.generateListPdfBlob = function () { return Promise.resolve(new Blob([])); };
  `,
  "@/src/utils/downloadBlob": `
    exports.downloadBlob = function (blob, name) {
      blob.text().then(function (text) { window.__exports.push({ name: name, text: text }); });
    };
  `,
};

/** Monta el componente `exportName` del módulo `entry` con su propio arnés. */
const harness = (exportName: string) => `
  var React = window.__modules[0];
  var ReactDOMClient = window.__modules[1];
  var Query = window.__modules[2];
  var SessionProvider = window.__modules[3].SessionProvider;
  var Toaster = window.__modules[4].Toaster;
  var Theme = window.__modules[5].Theme;
  var Component = window.__modules[6][${JSON.stringify(exportName)}];
  var h = React.createElement;
  window.__exports = [];
  window.__requests = [];
  window.__waiting = [];
  window.__hold = false;
  window.__answer = function (value) {
    if (!window.__hold) return Promise.resolve(value);
    return new Promise(function (resolve) { window.__waiting.push(function () { resolve(value); }); });
  };
  window.__release = function () {
    window.__hold = false;
    window.__waiting.splice(0).forEach(function (go) { go(); });
  };
  window.__client = new Query.QueryClient({
    defaultOptions: { queries: { staleTime: 900000, retryDelay: 1, refetchOnWindowFocus: false } }
  });
  var session = { expires: "2099-01-01T00:00:00.000Z", user: { id: "1", role: "admin", permissions: [] } };
  ReactDOMClient.createRoot(document.getElementById("root")).render(
    h(Theme, null,
      h(SessionProvider, { session: session, refetchOnWindowFocus: false },
        h(Query.QueryClientProvider, { client: window.__client }, h(Component), h(Toaster)))));
`;

interface HarnessWindow {
  __requests: string[];
  __exports: { name: string; text: string }[];
  __hold: boolean;
  __release: () => void;
}

const ORIGIN = "http://harness.test";
const scripts: Record<string, string> = {};

const open = async (
  page: Page,
  { entry, exportName, stubs, path, search = "" }: {
    entry: string;
    exportName: string;
    stubs: Record<string, string>;
    path: string;
    search?: string;
  },
) => {
  scripts[entry] ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "next-auth/react",
      "react-hot-toast",
      "@radix-ui/themes",
      entry,
      "axios",
    ],
    {
      aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" },
      stubs: { ...COMMON_STUBS, ...stubs },
    },
  );
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${inline(
    scripts[entry],
  )}${inline(harness(exportName))}</body></html>`;
  await page.route(`${ORIGIN}/**`, (route) =>
    route.request().url().includes("/api/auth/")
      ? route.fulfill({ status: 200, contentType: "application/json", body: "{}" })
      : route.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
  const loadErrors: string[] = [];
  page.on("pageerror", (error) => loadErrors.push(error.message));
  await page.goto(`${ORIGIN}${path}${search}`);
  expect(loadErrors).toEqual([]);
};

const requests = (page: Page) =>
  page.evaluate(() => [...(window as unknown as HarnessWindow).__requests]);
const exportsOf = (page: Page) =>
  page.evaluate(() => (window as unknown as HarnessWindow).__exports);
const hold = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as HarnessWindow).__hold = true;
  });
const release = (page: Page) =>
  page.evaluate(() => (window as unknown as HarnessWindow).__release());

// ── Clientes ─────────────────────────────────────────────────────────────────

const CUSTOMER_STUBS = {
  // Activos sin parámetro; `activo=false`, los dados de baja (como el backend).
  "@/src/features/accounting-customers/services/actions": `
    var customer = function (id, nombre, activo) {
      return { id: id, nombre: nombre, razon_social: nombre + " SA", rfc: "RFC" + id, correo: null,
        telefono: null, celular: null, ciudad: null, estado: null, activo: activo };
    };
    exports.getAccountingCustomers = function (options) {
      var activo = !options || options.activo !== false;
      window.__requests.push(activo ? "activos" : "bajas");
      return window.__answer(activo
        ? [customer(1, "ANA", true), customer(2, "BETO", true)]
        : [customer(3, "CARLA", false)]);
    };
  `,
};

const openCustomers = (page: Page, search = "") =>
  open(page, {
    entry: "@/src/features/accounting-customers/components/AccountingCustomerList",
    exportName: "AccountingCustomerList",
    stubs: CUSTOMER_STUBS,
    path: "/finance/accounting-customers",
    search,
  });
const estatus = (page: Page) => page.getByLabel("Estatus");
const customerCsv = (page: Page) => page.getByRole("button", { name: "Exportar clientes a Excel" });

test.describe("Clientes: estatus en la URL", () => {
  test("«Dados de baja» escribe activo=false y lo pide; «Activos» lo quita", async ({ page }) => {
    await openCustomers(page);
    await expect(page.getByText("ANA", { exact: true })).toBeVisible();
    expect(await requests(page)).toEqual(["activos"]);
    expect(new URL(page.url()).search).toBe("");

    await estatus(page).selectOption("bajas");
    await expect(page.getByText("CARLA", { exact: true })).toBeVisible();
    expect(new URL(page.url()).search).toBe("?activo=false");
    expect(await requests(page)).toEqual(["activos", "bajas"]);

    await estatus(page).selectOption("activos");
    await expect(page.getByText("ANA", { exact: true })).toBeVisible();
    expect(new URL(page.url()).search).toBe("");
    // La vista de activos ya estaba en caché: no se vuelve a pedir.
    expect(await requests(page)).toEqual(["activos", "bajas"]);
  });

  test("una URL con activo=false abre en bajas; un valor inválido, en activos", async ({ page }) => {
    await openCustomers(page, "?activo=false");
    await expect(page.getByText("CARLA", { exact: true })).toBeVisible();
    await expect(estatus(page)).toHaveValue("bajas");
    expect(await requests(page)).toEqual(["bajas"]);

    await page.unrouteAll();
    await openCustomers(page, "?activo=xyz");
    await expect(page.getByText("ANA", { exact: true })).toBeVisible();
    await expect(estatus(page)).toHaveValue("activos");
    expect(await requests(page)).toEqual(["activos"]);
  });

  test("la exportación solo sale con las filas de la vista vigente", async ({ page }) => {
    await openCustomers(page);
    await expect(page.getByText("ANA", { exact: true })).toBeVisible();

    // Mientras llega la otra vista se ven las filas anteriores: no se exporta.
    await hold(page);
    await estatus(page).selectOption("bajas");
    await expect(customerCsv(page)).toBeDisabled();

    await release(page);
    await expect(page.getByText("CARLA", { exact: true })).toBeVisible();
    await expect(customerCsv(page)).toBeEnabled();
    await customerCsv(page).click();
    await expect.poll(() => exportsOf(page).then((files) => files.length)).toBe(1);
    const [file] = await exportsOf(page);
    expect(file.name).toMatch(/^clientes-bajas-/);
    expect(file.text).toContain("CARLA");
    expect(file.text).not.toContain("ANA");
  });
});

// ── Bancos: candado del alta y blur hacia «Cerrar» ───────────────────────────

const BANK_STUBS = {
  "@/src/features/banks/services/actions": `
    var banks = [{ id: 1, empresa: 1, nombre: "BBVA", codigo: "012", swift: null, observaciones: null,
      created_at: null, updated_at: null, activo: true }];
    exports.getBanks = function () { return Promise.resolve(banks.slice()); };
    exports.createBank = function (body) {
      window.__requests.push(JSON.stringify(body));
      var created = Object.assign({ id: 2, empresa: 1, created_at: null, updated_at: null, activo: true }, body);
      return window.__answer(created).then(function (value) { banks.push(value); return value; });
    };
    exports.updateBank = function () { return Promise.resolve(banks[0]); };
    exports.setBankActivo = function () { return Promise.resolve(banks[0]); };
  `,
};

const openBanks = (page: Page) =>
  open(page, {
    entry: "@/src/features/banks/components/BankList",
    exportName: "default",
    stubs: BANK_STUBS,
    path: "/finance/banks",
  });
const bankDialog = (page: Page) => page.getByRole("dialog");
const closeButton = (page: Page) => bankDialog(page).getByRole("button", { name: "Cerrar", exact: true });

test.describe("Bancos: formulario de alta", () => {
  test("el diálogo no se cierra mientras el alta está en curso", async ({ page }) => {
    await openBanks(page);
    await expect(page.getByText("BBVA", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "+ Nuevo Banco" }).click();
    await bankDialog(page).locator('input[name="nombre"]').fill("PRUEBA");
    await bankDialog(page).locator('input[name="codigo"]').fill("T1");

    await hold(page);
    await bankDialog(page).getByRole("button", { name: "Registrar Banco" }).click();
    await expect.poll(() => requests(page)).toHaveLength(1);

    await page.keyboard.press("Escape");
    await closeButton(page).click();
    await expect(bankDialog(page)).toBeVisible();

    await release(page);
    await expect(bankDialog(page)).toHaveCount(0);
    await expect(page.getByText("PRUEBA", { exact: true })).toBeVisible();
    expect(await requests(page)).toHaveLength(1);
  });

  test("un blur hacia «Cerrar» no pinta el error; hacia otro campo, sí", async ({ page }) => {
    await openBanks(page);
    await expect(page.getByText("BBVA", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "+ Nuevo Banco" }).click();
    const nombre = bankDialog(page).locator('input[name="nombre"]');
    const required = bankDialog(page).getByText("El nombre es requerido");

    await nombre.focus();
    await closeButton(page).focus();
    await expect(required).toHaveCount(0);

    await nombre.focus();
    await bankDialog(page).locator('input[name="codigo"]').focus();
    await expect(required).toBeVisible();
  });

  test("un solo clic en «Cerrar» con un campo vacío enfocado cierra el diálogo", async ({ page }) => {
    await openBanks(page);
    await expect(page.getByText("BBVA", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "+ Nuevo Banco" }).click();
    await bankDialog(page).locator('input[name="nombre"]').focus();
    await closeButton(page).click();
    await expect(bankDialog(page)).toHaveCount(0);
  });
});
