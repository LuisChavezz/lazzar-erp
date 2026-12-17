import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1002: cómo se conectan las consultas del listado de facturas con los KPIs,
 * las opciones y la exportación. Monta en Chromium `InvoiceStats` e
 * `InvoiceList` REALES, con `useInvoices`, `useUrlFilters`, la barra y la tabla
 * reales. Solo se sustituyen la petición, la navegación de Next y lo que no es
 * parte del listado (diálogos, correo, el PDF y los selectores de cliente y
 * vendedor, que buscan en su propio endpoint y se prueban en
 * `entity-picker-filter.spec.ts`: aquí el de vendedor es un `<select>` fijo).
 */

const noComponent = (name: string) => `exports.${name} = function () { return null; };`;

const STUBS = {
  "next/link": `exports.__esModule = true; exports.default = "a";`,
  // La URL es la del navegador; `replaceState` avisa, como en Next.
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
  "@/src/features/invoicing/services/actions": `
    exports.getInvoices = function (params) { return window.__request(params || {}); };
  `,
  "@/src/features/invoicing/hooks/useInvoiceListDocumentActions": `
    exports.InvoiceRowActionsProvider = function (props) { return props.children; };
    exports.useInvoiceRowActionsContext = function () {
      return {
        pendingIds: [], companyPending: false,
        canCancel: function () { return false; }, canCancelCfdi: function () { return false; }
      };
    };
    exports.useInvoiceListDocumentActions = function () { return { emailDialog: null }; };
  `,
  "@/src/features/invoicing/components/CreateInvoiceDialog": noComponent("CreateInvoiceDialog"),
  "@/src/features/invoicing/components/InvoiceCancelDialog": noComponent("InvoiceCancelDialog"),
  "@/src/features/invoicing/components/CancelledInvoiceCfdiCancelDialog": noComponent(
    "CancelledInvoiceCfdiCancelDialog",
  ),
  "@/src/features/invoicing/components/InvoiceSendEmailConfirmDialog": noComponent(
    "InvoiceSendEmailConfirmDialog",
  ),
  "@/src/features/auth/components/SessionRecoveryProvider": `
    exports.useSessionRecovery = function () { return { phase: "idle" }; };
  `,
  "@/src/features/customers/components/CustomerFilterPicker": noComponent("CustomerFilterPicker"),
  "@/src/features/users/components/SellerFilterPicker": `
    var React = require("react");
    exports.SellerFilterPicker = function (props) {
      return React.createElement("select", {
          "aria-label": "Vendedor",
          value: props.value === undefined ? "" : String(props.value),
          onChange: function (event) { props.onChange(event.target.value ? Number(event.target.value) : undefined); }
        },
          React.createElement("option", { value: "" }, "Todos los vendedores"),
          React.createElement("option", { value: "7" }, "Ana"),
          React.createElement("option", { value: "8" }, "Beto"));
    };
  `,
  "@/src/utils/listPdfBlob": `
    exports.compactListPdfProps = function () { return {}; };
    exports.generateListPdfBlob = function () { return Promise.resolve(new Blob([])); };
  `,
  // El archivo se guarda en la página en lugar de descargarse.
  "@/src/utils/downloadBlob": `
    exports.downloadBlob = function (blob) {
      blob.text().then(function (text) { window.__exports.push(text); });
    };
  `,
};

/**
 * Backend simulado: filtra por `vendedor`. `__mode[clave]` decide la respuesta
 * de cada petición (`"all"` sin filtros, o el id del vendedor): `hold` la
 * retiene hasta `__release(clave)` y `fail` responde con error.
 */
const HARNESS = `
  var React = window.__modules[0];
  var ReactDOMClient = window.__modules[1];
  var Query = window.__modules[2];
  var SessionProvider = window.__modules[3].SessionProvider;
  var Toaster = window.__modules[4].Toaster;
  var Theme = window.__modules[5].Theme;
  var Stats = window.__modules[6].InvoiceStats;
  var List = window.__modules[7].InvoiceList;
  var h = React.createElement;

  var invoice = function (id, vendedor, nombre) {
    return {
      id: id, folio: "F-" + id, estatus: "Emitida", fecha_emision: "2026-10-01", fecha_vencimiento: "2026-10-31",
      pedido: null, pedido_folio: null, cliente: 5, cliente_nombre: "ACME", vendedor: vendedor,
      vendedor_nombre: nombre, cantidad: 1, precio_unitario: null, subtotal: "100.00", impuestos: "16.00",
      total: "116.00", moneda: 1, moneda_nombre: "MXN", activo: true, cfdi_uuid: null,
      cfdi_cancelacion_solicitada: false, cfdi_cancelacion_motivo: null, cfdi_cancelado: false, cfdi_pendiente: false
    };
  };
  var rows = [invoice(1, 7, "Ana"), invoice(2, 7, "Ana"), invoice(3, 8, "Beto")];
  window.__exports = [];
  window.__requests = [];
  window.__waiting = {};
  window.__request = function (params) {
    var key = params.vendedor ? String(params.vendedor) : "all";
    window.__requests.push(key);
    var answer = function () {
      return rows.filter(function (row) { return !params.vendedor || row.vendedor === params.vendedor; });
    };
    if (window.__mode[key] === "fail") return Promise.reject(new Error("500"));
    if (window.__mode[key] !== "hold") return Promise.resolve(answer());
    return new Promise(function (resolve) {
      window.__waiting[key] = function () { resolve(answer()); };
    });
  };
  window.__release = function (key) { window.__mode[key] = "ok"; window.__waiting[key](); };
  window.__client = new Query.QueryClient({
    defaultOptions: { queries: { staleTime: 900000, retryDelay: 1, refetchOnWindowFocus: false } }
  });
  ReactDOMClient.createRoot(document.getElementById("root")).render(
    h(Theme, null,
      h(SessionProvider, { session: null, refetchOnWindowFocus: false },
        h(Query.QueryClientProvider, { client: window.__client }, h(Stats), h(List), h(Toaster)))));
`;

type Mode = Record<string, "ok" | "hold" | "fail">;
interface HarnessWindow {
  __mode: Mode;
  __requests: string[];
  __exports: string[];
  __release: (key: string) => void;
  __client: { invalidateQueries: (filters: { queryKey: string[] }) => Promise<void> };
}

const ORIGIN = "http://harness.test";
let script: string | undefined;

const open = async (page: Page, { search = "", mode = {} }: { search?: string; mode?: Mode } = {}) => {
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "next-auth/react",
      "react-hot-toast",
      "@radix-ui/themes",
      "@/src/features/invoicing/components/InvoiceStats",
      "@/src/features/invoicing/components/InvoiceList",
    ],
    { aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" }, stubs: STUBS },
  );
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${inline(
    `window.__mode = ${JSON.stringify(mode)};`,
  )}${inline(script)}${inline(HARNESS)}</body></html>`;
  await page.route(`${ORIGIN}/**`, (route) =>
    route.request().url().includes("/api/auth/")
      ? route.fulfill({ status: 200, contentType: "application/json", body: "{}" })
      : route.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
  // Un fallo al cargar el paquete dejaría la página vacía y sin explicación.
  const loadErrors: string[] = [];
  page.on("pageerror", (error) => loadErrors.push(error.message));
  await page.goto(`${ORIGIN}/finance/invoicing${search}`);
  expect(loadErrors).toEqual([]);
};

const state = (page: Page) =>
  page.evaluate(() => {
    const { __requests, __exports } = window as unknown as HarnessWindow;
    return { requests: [...__requests].sort(), exports: __exports };
  });
const setMode = (page: Page, mode: Mode) =>
  page.evaluate((next) => {
    (window as unknown as HarnessWindow).__mode = next;
  }, mode);
const forgetRequests = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as HarnessWindow).__requests = [];
  });
const release = (page: Page, key: string) =>
  page.evaluate((k) => (window as unknown as HarnessWindow).__release(k), key);
const invalidate = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as HarnessWindow).__client.invalidateQueries({ queryKey: ["invoices"] }),
  );

const csv = (page: Page) => page.getByRole("button", { name: "Exportar facturas a Excel" });
const pdf = (page: Page) => page.getByRole("button", { name: "Exportar facturas a PDF" });
const folio = (page: Page, text: string) => page.getByRole("button", { name: `Ver acciones de ${text}` });
const kpis = (page: Page) => page.getByText("Total Facturado");
const vendedor = (page: Page) => page.getByLabel("Vendedor", { exact: true });
const optionsErrors = (page: Page) =>
  page.getByRole("alert").filter({ hasText: "No se pudieron cargar las opciones" });

test.describe("consultas del listado de facturas", () => {
  test("sin filtros, la lista, los KPIs y las opciones comparten una petición", async ({ page }) => {
    await open(page);
    await expect(folio(page, "F-3")).toBeVisible();
    await expect(kpis(page)).toBeVisible();
    expect((await state(page)).requests).toEqual(["all"]);

    await forgetRequests(page);
    await invalidate(page);
    expect((await state(page)).requests).toEqual(["all"]);
  });

  test("solo con un filtro sale una segunda petición, y quitarlo no pide nada", async ({ page }) => {
    await open(page);
    await expect(folio(page, "F-3")).toBeVisible();
    await vendedor(page).selectOption("8");
    await expect(folio(page, "F-1")).toHaveCount(0);
    expect(new URL(page.url()).search).toBe("?vendedor=8");
    expect((await state(page)).requests).toEqual(["8", "all"]);

    await page.getByRole("button", { name: "Limpiar filtros" }).click();
    await expect(folio(page, "F-1")).toBeVisible();
    expect((await state(page)).requests).toEqual(["8", "all"]);
  });

  test("la exportación espera a la primera carga", async ({ page }) => {
    await open(page, { mode: { all: "hold" } });
    await expect(csv(page)).toBeDisabled();
    await expect(pdf(page)).toBeDisabled();
    await release(page, "all");
    await expect(csv(page)).toBeEnabled();
    await expect(pdf(page)).toBeEnabled();
  });

  test("mientras carga un filtro se ven las filas anteriores, pero no se exportan", async ({ page }) => {
    await open(page);
    await expect(folio(page, "F-3")).toBeVisible();
    await setMode(page, { "8": "hold" });
    await vendedor(page).selectOption("8");
    await expect(page.locator('[aria-busy="true"]').filter({ has: csv(page) })).toHaveCount(1);
    await expect(folio(page, "F-1")).toBeVisible();
    await expect(csv(page)).toBeDisabled();
    await expect(pdf(page)).toBeDisabled();

    await release(page, "8");
    await expect(folio(page, "F-1")).toHaveCount(0);
    await csv(page).click();
    await expect.poll(async () => (await state(page)).exports.length).toBe(1);
    const [exported] = (await state(page)).exports;
    expect(exported).toContain("F-3");
    expect(exported).not.toContain("F-1");
  });

  test("con la URL ya en otro filtro, el clic se rechaza en lugar de exportar lo anterior", async ({ page }) => {
    await open(page);
    await expect(folio(page, "F-3")).toBeVisible();
    // El `replaceState` del prototipo no avisa: la URL cambió y el render aún no.
    await page.evaluate(() => History.prototype.replaceState.call(history, null, "", "?vendedor=8"));
    await csv(page).click();
    await expect(page.getByText("Las facturas aún se están actualizando")).toBeVisible();
    expect((await state(page)).exports).toEqual([]);
  });

  test("si falla un filtro no se exporta, y Reintentar recupera la lista", async ({ page }) => {
    await open(page, { search: "?vendedor=8", mode: { "8": "fail" } });
    await expect(page.getByText("Error al cargar las facturas")).toBeVisible();
    await expect(csv(page)).toBeDisabled();

    // El listado completo sí cargó: "Reintentar" solo repite lo que falló.
    await setMode(page, {});
    await forgetRequests(page);
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(folio(page, "F-3")).toBeVisible();
    await expect(csv(page)).toBeEnabled();
    expect((await state(page)).requests).toEqual(["8"]);
  });

  test("si falla el listado completo, las opciones lo dicen y Actualizar datos lo recupera", async ({ page }) => {
    await open(page, { search: "?vendedor=8", mode: { all: "fail" } });
    await expect(folio(page, "F-3")).toBeVisible();
    // Un solo aviso: de la lista completa ya solo salen las opciones de estatus y CFDI.
    await expect(optionsErrors(page)).toHaveCount(1);
    await expect(kpis(page)).toHaveCount(0);

    await setMode(page, {});
    await forgetRequests(page);
    await page.getByRole("button", { name: "Actualizar datos" }).click();
    await expect(optionsErrors(page)).toHaveCount(0);
    await expect(kpis(page)).toBeVisible();
    expect((await state(page)).requests).toEqual(["8", "all"]);
  });

  test("con un filtro, Actualizar datos también relee la lista completa", async ({ page }) => {
    await open(page, { search: "?vendedor=8" });
    await expect(folio(page, "F-3")).toBeVisible();
    await forgetRequests(page);
    await page.getByRole("button", { name: "Actualizar datos" }).click();
    await expect.poll(async () => (await state(page)).requests).toEqual(["8", "all"]);

    // Al limpiar los filtros se ve esa lista, sin otra petición.
    await page.getByRole("button", { name: "Limpiar filtros" }).click();
    await expect(folio(page, "F-1")).toBeVisible();
    expect((await state(page)).requests).toEqual(["8", "all"]);
  });

  test("Actualizar datos muestra progreso hasta que terminan las dos listas", async ({ page }) => {
    const refresh = page.getByRole("button", { name: "Actualizar datos" });
    await open(page, { search: "?vendedor=8" });
    await expect(folio(page, "F-3")).toBeVisible();
    await expect(refresh).toBeEnabled();
    await setMode(page, { all: "hold" });
    await forgetRequests(page);
    await refresh.click();
    await expect.poll(async () => (await state(page)).requests).toEqual(["8", "all"]);
    await page.waitForTimeout(300);
    await expect(refresh).toBeDisabled();
    await release(page, "all");
    await expect(refresh).toBeEnabled();
  });

  test("si fallan las dos, Reintentar recupera las dos", async ({ page }) => {
    await open(page, { search: "?vendedor=8", mode: { all: "fail", "8": "fail" } });
    await expect(page.getByText("Error al cargar las facturas")).toBeVisible();
    await expect(optionsErrors(page)).toHaveCount(1);

    await setMode(page, {});
    await forgetRequests(page);
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(folio(page, "F-3")).toBeVisible();
    await expect(kpis(page)).toBeVisible();
    expect((await state(page)).requests).toEqual(["8", "all"]);
  });

  test("si una actualización falla, quedan las filas y se pueden exportar", async ({ page }) => {
    await open(page);
    await expect(folio(page, "F-3")).toBeVisible();
    await setMode(page, { all: "fail" });
    await invalidate(page);
    await expect(page.getByText("Mostrando datos anteriores")).toBeVisible();
    await expect(folio(page, "F-3")).toBeVisible();
    await expect(csv(page)).toBeEnabled();
  });
});
