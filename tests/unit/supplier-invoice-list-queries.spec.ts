import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1010: consultas, `?factura=` y diálogos del listado de facturas de
 * proveedor. Mismo arnés que `cxp-list-queries.spec.ts`: monta en Chromium la
 * `SupplierInvoiceList` REAL, con sus hooks, la barra, la tabla y el detalle
 * reales. Solo se sustituyen las peticiones, la navegación de Next, el alta
 * (el asistente, fuera de alcance) y el botón del PDF del ERP.
 */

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
    exports.useRouter = function () { return { push: function () {}, replace: function () {} }; };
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
  "@/src/features/supplier-invoices/services/actions": `
    exports.getSupplierInvoicesLigeras = function (params) { return window.__request(params || {}); };
    exports.getSupplierInvoice = function (id) { return window.__detail(id); };
    exports.getSupplierInvoices = function () { return Promise.resolve([]); };
    exports.updateSupplierInvoice = function () { return Promise.resolve({}); };
    exports.cancelSupplierInvoice = function () { return Promise.resolve({}); };
    exports.deleteSupplierInvoice = function () { return Promise.resolve(); };
    exports.createSupplierInvoice = function () { return Promise.resolve({}); };
    exports.uploadSupplierInvoicePdf = function () { return Promise.resolve({}); };
    exports.getSupplierInvoiceMergedPdf = function () { return Promise.resolve({}); };
    exports.ajustarFacturaMaquila = function (args) { return window.__adjust(args); };
  `,
  // El asistente de alta (fuera de alcance): un botón que crea la factura en el
  // servidor simulado, invalida el prefijo como \`useCreateSupplierInvoice\` y
  // avisa a la lista.
  "@/src/features/supplier-invoices/components/SupplierInvoiceForm": `
    var React = require("react");
    var Query = require("@tanstack/react-query");
    exports.__esModule = true;
    exports.default = function (props) {
      var client = Query.useQueryClient();
      return React.createElement("button", {
        type: "button",
        onClick: function () {
          var created = window.__create();
          client.invalidateQueries({ queryKey: ["facturas-proveedor"] });
          props.onSuccess(created);
        }
      }, "Crear factura de prueba");
    };
  `,
  "@/src/features/supplier-invoices/components/SupplierInvoicePdfButton": `
    exports.SupplierInvoicePdfButton = function () { return null; };
  `,
  // Sin React Compiler, las columnas cambiarían en cada render y remontarían las
  // celdas (un menú abierto se cerraría). Los filtros de encabezado se prueban
  // en `supplier-invoice-list-filters.spec.ts`.
  "@/src/components/withHeaderFilters": `
    var stable;
    exports.withHeaderFilters = function (columns) { return (stable = stable || columns); };
  `,
  "@/src/features/auth/components/SessionRecoveryProvider": `
    exports.useSessionRecovery = function () { return { phase: "idle" }; };
  `,
  "@/src/utils/listPdfBlob": `
    exports.compactListPdfProps = function () { return {}; };
    exports.generateListPdfBlob = function () { return Promise.resolve(new Blob([])); };
  `,
  "@/src/utils/downloadBlob": `exports.downloadBlob = function () {};`,
};

/**
 * Backend simulado: el listado ligero filtra por `proveedor` y trae
 * `num_partidas`; el detalle trae las partidas. `__mode[clave]` decide la
 * respuesta (`"all"`, el id del proveedor o `"detail"`): `hold` la retiene
 * hasta `__release(clave)`, `fail` responde 500 y `missing` 404.
 */
const HARNESS = `
  var React = window.__modules[0];
  var ReactDOMClient = window.__modules[1];
  var Query = window.__modules[2];
  var SessionProvider = window.__modules[3].SessionProvider;
  var Toaster = window.__modules[4].Toaster;
  var Theme = window.__modules[5].Theme;
  var List = window.__modules[6].default;
  var AxiosError = window.__modules[7].AxiosError;
  var h = React.createElement;

  var factura = function (id, proveedor, values) {
    return Object.assign({
      id: id, empresa: 1, sucursal: 1, proveedor: proveedor, oc: 500 + id, oc_folio: "OC-" + id,
      salida_maquila: null, salida_maquila_folio: null, recepcion: 900 + id, recepcion_folio: "RC-" + id,
      moneda: 1, proveedor_nombre: proveedor === 7 ? "ANA" : "BETO", moneda_codigo: "MXN",
      fecha_emision: "2026-11-01", fecha_vencimiento: "2026-12-31", folio: "F-" + id,
      subtotal: "100.00", descuento: "0.00", impuestos: "16.00", total: "116.00", estatus: "Registrada",
      observaciones: null, activo: true, created_at: null, updated_at: null, tiene_pdf_adjunto: false,
      pdf_adjunto_nombre: null, responsable: 5, responsable_nombre: "Ana Ruiz", motivo_cancelacion: "",
      fecha_cancelacion: null, cancelado_por: null, cancelado_por_nombre: null
    }, values);
  };
  var lineas = function (id) {
    return [{ id: id * 10, factura_proveedor: id, oc_detalle: 1, recepcion_detalle: 2, producto: 3,
      producto_nombre: "PRODUCTO DE " + id, producto_codigo: null, cantidad: "1.00", precio_unitario: "100.00",
      descuento: "0.00", impuesto: "16.00", subtotal: "100.00", total: "116.00" }];
  };
  var rows = [factura(1, 7), factura(2, 7), factura(3, 8)];
  window.__requests = [];
  window.__details = [];
  window.__waiting = {};
  var httpError = function (status, data) {
    return new AxiosError(String(status), "ERR_BAD_REQUEST", undefined, undefined, { status: status, data: data });
  };
  var respond = function (key, answer) {
    var mode = window.__mode[key];
    if (mode === "fail") return Promise.reject(httpError(500, {}));
    if (mode === "missing") return Promise.reject(httpError(404, { detail: "No encontrado." }));
    if (mode !== "hold") return Promise.resolve(answer());
    return new Promise(function (resolve) {
      (window.__waiting[key] = window.__waiting[key] || []).push(function () { resolve(answer()); });
    });
  };
  window.__request = function (params) {
    var key = params.proveedor ? String(params.proveedor) : "all";
    window.__requests.push(JSON.stringify(params));
    var result = rows
      .filter(function (row) { return !params.proveedor || row.proveedor === params.proveedor; })
      .map(function (row) { return Object.assign({}, row, { num_partidas: 1 }); });
    return respond(key, function () { return result; });
  };
  window.__detail = function (id) {
    window.__details.push(id);
    return respond("detail", function () {
      var row = rows.find(function (r) { return r.id === id; });
      if (!row) throw httpError(404, { detail: "No encontrado." });
      return Object.assign({}, row, { factura_proveedor_detalles: lineas(id) });
    });
  };
  window.__adjust = function () { return Promise.resolve({}); };
  window.__create = function () {
    var created = factura(4, 8, { folio: "F-NUEVA", estatus: "Borrador" });
    rows = [created].concat(rows);
    return created;
  };
  window.__release = function (key) {
    window.__mode[key] = "ok";
    (window.__waiting[key] || []).splice(0).forEach(function (answer) { answer(); });
  };
  window.__client = new Query.QueryClient({
    defaultOptions: { queries: { staleTime: 900000, retryDelay: 1, refetchOnWindowFocus: false } }
  });
  var session = { expires: "2099-01-01T00:00:00.000Z", user: { id: "1", role: "admin", permissions: [] } };
  ReactDOMClient.createRoot(document.getElementById("root")).render(
    h(Theme, null,
      h(SessionProvider, { session: session, refetchOnWindowFocus: false },
        h(Query.QueryClientProvider, { client: window.__client }, h(List), h(Toaster)))));
`;

type Mode = Record<string, "ok" | "hold" | "fail" | "missing">;
interface HarnessWindow {
  __mode: Mode;
  __requests: string[];
  __details: number[];
  __release: (key: string) => void;
}

const ORIGIN = "http://harness.test";
let script: string | undefined;

const open = async (page: Page, { mode = {}, search = "" }: { mode?: Mode; search?: string } = {}) => {
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "next-auth/react",
      "react-hot-toast",
      "@radix-ui/themes",
      "@/src/features/supplier-invoices/components/SupplierInvoiceList",
      "axios",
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
  const loadErrors: string[] = [];
  page.on("pageerror", (error) => loadErrors.push(error.message));
  await page.goto(`${ORIGIN}/finance/supplier-invoices${search}`);
  expect(loadErrors).toEqual([]);
};

const harness = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as HarnessWindow;
    return { requests: [...w.__requests], details: [...w.__details] };
  });
const setMode = (page: Page, mode: Mode) =>
  page.evaluate((next) => {
    (window as unknown as HarnessWindow).__mode = next;
  }, mode);
const release = (page: Page, key: string) =>
  page.evaluate((k) => (window as unknown as HarnessWindow).__release(k), key);
const changeUrl = (page: Page, search: string) =>
  page.evaluate((next) => history.replaceState(null, "", next), search);
const search = (page: Page) => page.evaluate(() => location.search);

const tableBody = (page: Page) => page.locator("tbody").first();
const menu = (page: Page, folio: string) =>
  page.getByRole("button", { name: `Ver acciones de ${folio}`, exact: true, includeHidden: true });
const detail = (page: Page) => page.getByRole("dialog").filter({ hasText: "Detalle de la Factura de Proveedor" });
const chooseAction = async (page: Page, folio: string, action: string) => {
  await menu(page, folio).click();
  await page.getByRole("menuitem", { name: action }).click();
};

test.describe("listado ligero", () => {
  test("abre con todos los proveedores: una sola petición ligera, compartida con las opciones", async ({ page }) => {
    await open(page);
    await expect(menu(page, "F-3")).toBeVisible();
    await expect(menu(page, "F-1")).toBeVisible();
    expect((await harness(page)).requests).toEqual([JSON.stringify({ ligero: true })]);
  });

  test("un filtro de la URL viaja al servidor; las opciones siguen saliendo del listado completo", async ({ page }) => {
    await open(page, { search: "?proveedor=8" });
    await expect(menu(page, "F-3")).toBeVisible();
    await expect(menu(page, "F-1")).toHaveCount(0);
    expect((await harness(page)).requests.sort()).toEqual(
      [JSON.stringify({ ligero: true }), JSON.stringify({ ligero: true, proveedor: 8 })].sort(),
    );
  });
});

test.describe("?factura=", () => {
  test("abre el detalle por id aunque el listado filtrado no la traiga, con las partidas del detalle", async ({ page }) => {
    await open(page, { search: "?proveedor=7&factura=3" });
    await expect(detail(page)).toContainText("F-3");
    await expect(detail(page)).toContainText("PRODUCTO DE 3");
    expect((await harness(page)).details).toContain(3);
  });

  test("solo, sin otro filtro, también abre el detalle", async ({ page }) => {
    await open(page, { search: "?factura=1" });
    await expect(detail(page)).toContainText("PRODUCTO DE 1");
  });

  test("al cerrar el detalle se quita de la URL y se conservan los filtros", async ({ page }) => {
    await open(page, { search: "?proveedor=7&factura=1" });
    await expect(detail(page)).toBeVisible();
    await detail(page).getByRole("button", { name: "Cerrar" }).first().click();
    await expect(detail(page)).toHaveCount(0);
    expect(await search(page)).toBe("?proveedor=7");
  });

  test("una factura que ya no existe (404) no abre nada, avisa y se quita de la URL", async ({ page }) => {
    await open(page, { search: "?factura=99" });
    await expect(page.getByText("La factura ya no está disponible.")).toBeVisible();
    await expect(detail(page)).toHaveCount(0);
    await expect.poll(() => search(page)).toBe("");
  });
});

test.describe("detalle desde la fila", () => {
  test("abre al instante con la fila y dice que las partidas cargan hasta que llega el detalle", async ({ page }) => {
    await open(page, { mode: { detail: "hold" } });
    await chooseAction(page, "F-2", "Ver detalle");
    await expect(detail(page)).toContainText("F-2");
    await expect(detail(page)).toContainText("Cargando partidas...");
    await release(page, "detail");
    await expect(detail(page)).toContainText("PRODUCTO DE 2");
  });

  test("si el detalle falla, las partidas ofrecen reintentar y el diálogo sigue abierto", async ({ page }) => {
    await open(page, { mode: { detail: "fail" } });
    await chooseAction(page, "F-2", "Ver detalle");
    await expect(detail(page)).toContainText("No se pudieron cargar las partidas.");
    await setMode(page, {});
    await detail(page).getByRole("button", { name: "Reintentar" }).click();
    await expect(detail(page)).toContainText("PRODUCTO DE 2");
  });
});

test.describe("mientras carga otro filtro", () => {
  test("un menú ya abierto no deja «Ver detalle»", async ({ page }) => {
    await open(page);
    await menu(page, "F-1").click();
    await setMode(page, { "8": "hold" });
    await changeUrl(page, "?proveedor=8");
    await expect(tableBody(page)).toHaveAttribute("inert");
    await page.getByRole("menuitem", { name: "Ver detalle" }).click();
    await expect(page.getByText("Espera a que termine de cargar el filtro.")).toBeVisible();
    await expect(detail(page)).toHaveCount(0);
    expect((await harness(page)).details).toEqual([]);
  });
});

test.describe("estados del detalle sin registro (EC-1010, revisión)", () => {
  test("mientras llega el detalle de `?factura=` se abre con «Cargando factura...»", async ({ page }) => {
    await open(page, { mode: { detail: "hold" }, search: "?proveedor=7&factura=3" });
    await expect(page.getByRole("dialog")).toContainText("Cargando factura...");
    await release(page, "detail");
    await expect(detail(page)).toContainText("PRODUCTO DE 3");
  });

  test("un error que no es 404 deja el diálogo abierto con «Reintentar» y conserva el parámetro", async ({ page }) => {
    await open(page, { mode: { detail: "fail" }, search: "?factura=3" });
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("No se pudo cargar la factura.");
    expect(await search(page)).toBe("?factura=3");
    await setMode(page, {});
    await dialog.getByRole("button", { name: "Reintentar" }).click();
    await expect(detail(page)).toContainText("PRODUCTO DE 3");
  });
});

test.describe("barra de filtros y SM", () => {
  test("con solo la SM no hay «Limpiar filtros»; limpiar la barra conserva la SM", async ({ page }) => {
    await open(page, { search: "?salida_maquila=35" });
    await expect(page.getByText("Maquila · SM #35")).toBeVisible();
    await expect(page.getByRole("button", { name: "Limpiar filtros" })).toHaveCount(0);
    await changeUrl(page, "?salida_maquila=35&proveedor=8");
    await page.getByRole("button", { name: "Limpiar filtros" }).click();
    await expect.poll(() => search(page)).toBe("?salida_maquila=35");
  });
});

test.describe("alta con filtros", () => {
  test("si la factura nueva no se ve con los filtros, avisa con «Ver» y no toca los filtros", async ({ page }) => {
    await open(page, { search: "?proveedor=7" });
    await expect(menu(page, "F-1")).toBeVisible();
    await page.getByRole("button", { name: "+ Nueva factura" }).click();
    await page.getByRole("button", { name: "Crear factura de prueba" }).click();
    await expect(page.getByText("se creó, pero no aparece con los filtros actuales")).toBeVisible();
    expect(await search(page)).toBe("?proveedor=7");
    await page.getByRole("button", { name: "Ver", exact: true }).click();
    await expect(detail(page)).toContainText("F-NUEVA");
    expect(await search(page)).toBe("?proveedor=7&factura=4");
  });

  test("si la factura nueva se ve, no hay aviso de filtros", async ({ page }) => {
    await open(page, { search: "?proveedor=8" });
    await expect(menu(page, "F-3")).toBeVisible();
    await page.getByRole("button", { name: "+ Nueva factura" }).click();
    await page.getByRole("button", { name: "Crear factura de prueba" }).click();
    await expect(menu(page, "F-NUEVA")).toBeVisible();
    await expect(page.getByText("no aparece con los filtros actuales")).toHaveCount(0);
  });
});
