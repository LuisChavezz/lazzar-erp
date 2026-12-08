import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1009: los diálogos y la paginación del listado de CxP. Mismo arnés que
 * `payment-list-queries.spec.ts`: monta en Chromium la `AccountsPayableList`
 * REAL, con sus hooks, la barra, la tabla, el detalle y la confirmación de
 * borrado reales. Solo se sustituyen las peticiones, la navegación de Next, el
 * "hoy" del backend y el alta (un botón que agrega la cuenta en el servidor e
 * invalida el prefijo, como hace `useCreateCuentaPorPagar`).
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
    exports.useRouter = function () { return { push: function () {} }; };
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
  "@/src/features/accounts-payable/services/actions": `
    exports.getCuentasPorPagar = function (params) { return window.__request(params || {}); };
    exports.getCuentaPorPagar = function (id) { return window.__detail(id); };
    exports.deleteCuentaPorPagar = function (id) { return window.__delete(id); };
    exports.cancelCuentaPorPagar = function () { return Promise.resolve(); };
    exports.createCuentaPorPagar = function () { return Promise.resolve({}); };
  `,
  "@/src/hooks/useBackendToday": `
    exports.useBackendToday = function () { return "2026-11-20"; };
  `,
  "@/src/features/accounts-payable/components/RegisterAccountPayableDialog": `
    var React = require("react");
    var Query = require("@tanstack/react-query");
    exports.RegisterAccountPayableDialog = function () {
      var client = Query.useQueryClient();
      return React.createElement("button", {
        type: "button",
        onClick: function () {
          window.__register();
          client.invalidateQueries({ queryKey: ["cuentas-por-pagar"] });
        }
      }, "Registrar CxP faltante");
    };
  `,
  // Sin React Compiler, las columnas cambiarían en cada render y remontarían las
  // celdas (un menú abierto se cerraría). Los filtros de encabezado se prueban
  // en `cxp-list-filters.spec.ts`.
  "@/src/components/withHeaderFilters": `
    var stable;
    exports.withHeaderFilters = function (columns) { return (stable = stable || columns); };
  `,
  "@/src/features/auth/components/SessionRecoveryProvider": `
    exports.useSessionRecovery = function () { return { phase: "idle" }; };
  `,
  // La exportación no se prueba aquí: sin el renderizador de PDF ni la descarga.
  "@/src/utils/listPdfBlob": `
    exports.compactListPdfProps = function () { return {}; };
    exports.generateListPdfBlob = function () { return Promise.resolve(new Blob([])); };
  `,
  "@/src/utils/downloadBlob": `exports.downloadBlob = function () {};`,
};

/**
 * Backend simulado: filtra por `proveedor`. `__mode[clave]` decide la respuesta
 * de cada petición (`"all"`, el id del proveedor, `"detail"` o `"delete"`):
 * `hold` la retiene hasta `__release(clave)`, `fail` responde 500 y `missing`
 * 404. `__hidden[clave]` son los ids que esa lista no trae.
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

  var cuenta = function (id, proveedor, values) {
    return Object.assign({
      id: id, empresa: 1, proveedor: proveedor, factura_proveedor: id * 10,
      proveedor_nombre: proveedor === 7 ? "ANA" : "BETO", factura_proveedor_folio: "F-" + id,
      moneda_id: 1, moneda_codigo: "MXN", fecha_emision: "2026-11-01", fecha_vencimiento: "2026-12-31",
      total: "116.00", saldo: "116.00", estatus: "Pendiente", total_pagado: "0.00", tiene_pagos: false,
      subtotal: "100.00", descuento: "0.00", impuestos: "16.00", responsable: 5, responsable_nombre: "Ana Ruiz",
      fecha_ultimo_pago: null, observaciones: null, created_at: null, updated_at: "2026-11-01T10:00:00Z"
    }, values);
  };
  var rows = [cuenta(1, 7), cuenta(2, 7), cuenta(3, 8)].concat(
    Array.from({ length: window.__extraRows }, function (_, i) {
      return cuenta(100 + i, 8, { fecha_emision: "2026-10-01" });
    })
  );
  window.__requests = [];
  window.__details = [];
  window.__deletes = [];
  window.__waiting = {};
  window.__hidden = {};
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
    var result = rows.filter(function (row) {
      return (!params.proveedor || row.proveedor === params.proveedor)
        && (window.__hidden[key] || []).indexOf(row.id) === -1;
    });
    return respond(key, function () { return result; });
  };
  window.__detail = function (id) {
    window.__details.push(id);
    return respond("detail", function () {
      return Object.assign({}, rows.find(function (row) { return row.id === id; }));
    });
  };
  window.__delete = function (id) {
    window.__deletes.push(id);
    return respond("delete", function () {
      rows = rows.filter(function (row) { return row.id !== id; });
    });
  };
  window.__register = function () {
    rows = [cuenta(9, 8, { fecha_emision: "2026-11-15" })].concat(rows);
  };
  window.__setValues = function (id, values) {
    rows = rows.map(function (row) { return row.id === id ? Object.assign({}, row, values) : row; });
  };
  window.__release = function (key) {
    window.__mode[key] = "ok";
    (window.__waiting[key] || []).splice(0).forEach(function (answer) { answer(); });
  };
  window.__client = new Query.QueryClient({
    defaultOptions: { queries: { staleTime: 900000, retryDelay: 1, refetchOnWindowFocus: false } }
  });
  // El selector de CxP de Pagos, ya en caché bajo el mismo prefijo.
  window.__client.setQueryData(["cuentas-por-pagar", 7], [cuenta(1, 7)]);
  var session = { expires: "2099-01-01T00:00:00.000Z", user: { id: "1", role: "admin", permissions: [] } };
  ReactDOMClient.createRoot(document.getElementById("root")).render(
    h(Theme, null,
      h(SessionProvider, { session: session, refetchOnWindowFocus: false },
        h(Query.QueryClientProvider, { client: window.__client }, h(List), h(Toaster)))));
`;

type Mode = Record<string, "ok" | "hold" | "fail" | "missing">;
interface HarnessWindow {
  __mode: Mode;
  __hidden: Record<string, number[]>;
  __details: number[];
  __deletes: number[];
  __setValues: (id: number, values: Record<string, unknown>) => void;
  __release: (key: string) => void;
  __client: {
    invalidateQueries: (filters: { queryKey: unknown[] }) => Promise<void>;
    getQueryState: (key: unknown[]) => { isInvalidated: boolean } | undefined;
  };
}

const ORIGIN = "http://harness.test";
let script: string | undefined;

const open = async (page: Page, { mode = {}, extraRows = 0 }: { mode?: Mode; extraRows?: number } = {}) => {
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "next-auth/react",
      "react-hot-toast",
      "@radix-ui/themes",
      "@/src/features/accounts-payable/components/AccountsPayableList",
      "axios",
    ],
    { aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" }, stubs: STUBS },
  );
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${inline(
    `window.__mode = ${JSON.stringify(mode)}; window.__extraRows = ${extraRows};`,
  )}${inline(script)}${inline(HARNESS)}</body></html>`;
  await page.route(`${ORIGIN}/**`, (route) =>
    route.request().url().includes("/api/auth/")
      ? route.fulfill({ status: 200, contentType: "application/json", body: "{}" })
      : route.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
  const loadErrors: string[] = [];
  page.on("pageerror", (error) => loadErrors.push(error.message));
  await page.goto(`${ORIGIN}/finance/accounts-payable`);
  expect(loadErrors).toEqual([]);
};

const harness = (page: Page) => page.evaluate(() => {
  const w = window as unknown as HarnessWindow;
  return { details: [...w.__details], deletes: [...w.__deletes] };
});
const setMode = (page: Page, mode: Mode) =>
  page.evaluate((next) => {
    (window as unknown as HarnessWindow).__mode = next;
  }, mode);
const setValues = (page: Page, id: number, values: Record<string, unknown>) =>
  page.evaluate(
    ([target, next]) =>
      (window as unknown as HarnessWindow).__setValues(target as number, next as Record<string, unknown>),
    [id, values] as const,
  );
const invalidate = (page: Page, key: unknown[]) =>
  page.evaluate((k) => (window as unknown as HarnessWindow).__client.invalidateQueries({ queryKey: k }), key);
const release = (page: Page, key: string) =>
  page.evaluate((k) => (window as unknown as HarnessWindow).__release(k), key);
const changeUrl = (page: Page, search: string) =>
  page.evaluate((next) => history.replaceState(null, "", next), search);

const DETAIL = (id: number) => ["cuentas-por-pagar", "detail", id];
const tableBody = (page: Page) => page.locator("tbody").first();
const menu = (page: Page, id: number) =>
  page.getByRole("button", { name: `Ver acciones de #${id}`, exact: true, includeHidden: true });
const dialogs = (page: Page) => page.locator('[role="dialog"], [role="alertdialog"]');
const chooseAction = async (page: Page, id: number, action: string) => {
  await menu(page, id).click();
  await page.getByRole("menuitem", { name: action }).click();
};

test.describe("detalle de la cuenta", () => {
  test("se relee en cada apertura y abre con la fila", async ({ page }) => {
    await open(page);
    await chooseAction(page, 1, "Ver detalle");
    await expect(dialogs(page)).toContainText("Detalle de la Cuenta por Pagar");
    await expect.poll(async () => (await harness(page)).details).toEqual([1]);
  });

  test("muestra Subtotal, Descuento, IVA y Total del backend, y «—» sin descuento", async ({ page }) => {
    await open(page);
    await setValues(page, 1, { subtotal: "600.00", descuento: "50.00", impuestos: "86.84", total: "636.84" });
    await chooseAction(page, 1, "Ver detalle");
    const importes =
      /Subtotal\D*([\d,.]+)\s*Descuento\D*([\d,.]+)\s*IVA\D*([\d,.]+)\s*Total\D*([\d,.]+)/;
    await expect(dialogs(page)).toContainText(importes);
    const [, subtotal, descuento, iva, total] = ((await dialogs(page).textContent()) ?? "")
      .match(importes)!
      .map((value) => Number(value.replaceAll(",", "")));
    expect([subtotal, descuento, iva, total]).toEqual([600, 50, 86.84, 636.84]);
    expect(subtotal - descuento + iva).toBeCloseTo(total, 2);

    await page.keyboard.press("Escape");
    await expect(dialogs(page)).toHaveCount(0);
    await setValues(page, 2, { subtotal: null, descuento: null, impuestos: null });
    await chooseAction(page, 2, "Ver detalle");
    await expect(dialogs(page)).toContainText(/Subtotal\s*—\s*Descuento\s*—\s*IVA\s*—/);
  });

  test("sigue abierto si su lectura falla por otra causa que un 404", async ({ page }) => {
    await open(page, { mode: { detail: "fail" } });
    await chooseAction(page, 1, "Ver detalle");
    await expect.poll(async () => (await harness(page)).details.length).toBeGreaterThan(0);
    await invalidate(page, DETAIL(1));
    await expect(dialogs(page)).toHaveCount(1);
  });

  test("un 404 de esta apertura lo cierra, avisa y relee todo el prefijo (también el selector de Pagos)", async ({ page }) => {
    await open(page);
    await chooseAction(page, 1, "Ver detalle");
    await expect(dialogs(page)).toHaveCount(1);
    await setMode(page, { detail: "missing" });
    await invalidate(page, DETAIL(1));
    await expect(dialogs(page)).toHaveCount(0);
    await expect(page.getByText("La cuenta por pagar ya no está disponible.")).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(
          () => (window as unknown as HarnessWindow).__client.getQueryState(["cuentas-por-pagar", 7])?.isInvalidated,
        ),
      )
      .toBe(true);
  });
});

test.describe("confirmación de borrado", () => {
  const confirmation = (page: Page) => dialogs(page).filter({ hasText: "Eliminar Cuenta por Pagar" });

  test("nombra la cuenta como estaba al abrir, aunque la fila salga al confirmar", async ({ page }) => {
    await open(page, { mode: { delete: "hold" } });
    await chooseAction(page, 1, "Eliminar cuenta");
    await expect(confirmation(page)).toContainText("cuenta por pagar #1 (factura F-1)");
    await confirmation(page).getByRole("button", { name: "Eliminar permanentemente" }).click();
    await expect(menu(page, 1)).toHaveCount(0);
    await expect(confirmation(page)).toContainText("cuenta por pagar #1 (factura F-1)");
    await release(page, "delete");
    await expect(confirmation(page)).toHaveCount(0);
    expect((await harness(page)).deletes).toEqual([1]);
  });

  test("se cierra con aviso si el detalle muestra otro estatus", async ({ page }) => {
    await open(page);
    await chooseAction(page, 1, "Eliminar cuenta");
    await expect(confirmation(page)).toHaveCount(1);
    await setValues(page, 1, { estatus: "Parcial", total_pagado: "16.00", saldo: "100.00" });
    await invalidate(page, DETAIL(1));
    await expect(confirmation(page)).toHaveCount(0);
    await expect(page.getByText("La cuenta por pagar cambió a parcial y ya no se eliminó.")).toBeVisible();
    expect((await harness(page)).deletes).toEqual([]);
  });

  test("se cierra con aviso si el detalle muestra pagos ligados sin cambio de estatus", async ({ page }) => {
    await open(page);
    await chooseAction(page, 1, "Eliminar cuenta");
    await expect(confirmation(page)).toHaveCount(1);
    await setValues(page, 1, { tiene_pagos: true });
    await invalidate(page, DETAIL(1));
    await expect(confirmation(page)).toHaveCount(0);
    await expect(page.getByText(/ya tiene pagos ligados y no se eliminó/)).toBeVisible();
    expect((await harness(page)).deletes).toEqual([]);
  });

  test("la guarda compara contra el detalle, no contra la lista", async ({ page }) => {
    await open(page);
    await chooseAction(page, 1, "Eliminar cuenta");
    await expect(confirmation(page)).toHaveCount(1);
    // La lista se relee con otro estatus, pero el detalle (la fuente) no cambia.
    await setValues(page, 1, { estatus: "Parcial" });
    await invalidate(page, ["cuentas-por-pagar", "list"]);
    await setValues(page, 1, { estatus: "Pendiente" });
    await expect(confirmation(page)).toHaveCount(1);
  });
});

test.describe("mientras carga otro filtro", () => {
  for (const action of ["Ver detalle", "Eliminar cuenta"]) {
    test(`un menú ya abierto no deja «${action}»`, async ({ page }) => {
      await open(page);
      await menu(page, 1).click();
      await setMode(page, { "8": "hold" });
      await changeUrl(page, "?proveedor=8");
      await expect(tableBody(page)).toHaveAttribute("inert");
      await page.getByRole("menuitem", { name: action }).click();
      await expect(page.getByText("Espera a que termine de cargar el filtro.")).toBeVisible();
      await expect(dialogs(page)).toHaveCount(0);
      expect((await harness(page)).details).toEqual([]);
    });
  }
});

test("registrar una CxP desde la página 2 vuelve a la primera para mostrarla", async ({ page }) => {
  await open(page, { extraRows: 30 });
  await expect(menu(page, 1)).toBeVisible();
  await page.getByRole("button", { name: /siguiente/i }).click();
  await expect(menu(page, 1)).toHaveCount(0);
  await page.getByRole("button", { name: "Registrar CxP faltante" }).click();
  await expect(menu(page, 9)).toBeVisible();
});
