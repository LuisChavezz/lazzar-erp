import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1003: las consultas, la exportación, el borrado y los diálogos del listado
 * de notas de crédito. Mismo arnés que `invoice-list-queries.spec.ts`: monta en
 * Chromium la `CreditNoteList` REAL, con su hook, la barra, la tabla y las
 * confirmaciones reales. Solo se sustituyen las peticiones, la navegación de
 * Next, el formulario de alta, el contenido del detalle y el PDF.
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
  "@/src/features/credit-notes/services/actions": `
    exports.getNotasCredito = function (params) { return window.__request(params || {}); };
    exports.deleteNotaCredito = function (id) { return window.__delete(id); };
  `,
  "@/src/features/invoicing/services/actions": "",
  "@/src/features/invoicing/hooks/useInvoiceRetrieveFresh": `
    exports.useInvoiceRetrieveFresh = function () { return { data: undefined }; };
  `,
  "@/src/features/credit-notes/components/CreditNoteForm": `
    exports.__esModule = true; exports.default = function () { return null; };
  `,
  "@/src/features/credit-notes/components/CreditNoteDetailDialog": `
    var React = require("react");
    exports.CreditNoteDetailDialog = function (props) {
      return React.createElement("div", { role: "dialog" }, "Detalle de " + props.nota.folio);
    };
  `,
  "@/src/features/auth/components/SessionRecoveryProvider": `
    exports.useSessionRecovery = function () { return { phase: "idle" }; };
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
 * de cada petición (`"all"` sin filtros, el id del vendedor o `"delete"`):
 * `hold` la retiene hasta `__release(clave)`, `fail` responde con error y
 * `reject`, con un 400 por campo. `__hidden[clave]` son los ids que esa lista no
 * trae.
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

  var nota = function (id, vendedor, nombre) {
    return {
      id: id, folio: "NC-" + id, estatus: "Borrador", fecha_emision: "2026-10-01", motivo: null,
      factura: 100 + id, factura_folio: "F-" + id, factura_uuid: null, cliente: 5, cliente_nombre: "ACME",
      vendedor: vendedor, vendedor_nombre: nombre, subtotal: "100.00", impuestos: "16.00", total: "116.00",
      moneda: 1, moneda_nombre: "MXN", tipo_cambio: "1.000000", cfdi_uuid: null, cfdi_pendiente: false,
      nota_credito_detalles: []
    };
  };
  var rows = [nota(1, 7, "Ana"), nota(2, 7, "Ana"), nota(3, 8, "Beto")];
  window.__exports = [];
  window.__requests = [];
  window.__waiting = {};
  window.__hidden = {};
  var respond = function (key, answer) {
    if (window.__mode[key] === "fail") return Promise.reject(new Error("500"));
    if (window.__mode[key] === "reject") {
      return Promise.reject(new AxiosError("400", "ERR_BAD_REQUEST", undefined, undefined, {
        status: 400, data: { vendedor: "Debe ser un entero válido." }
      }));
    }
    if (window.__mode[key] !== "hold") return Promise.resolve(answer());
    return new Promise(function (resolve, reject) {
      window.__waiting[key] = function (fails) { fails ? reject(new Error("500")) : resolve(answer()); };
    });
  };
  window.__request = function (params) {
    var key = params.vendedor ? String(params.vendedor) : "all";
    window.__requests.push(key);
    return respond(key, function () {
      return rows.filter(function (row) {
        return (!params.vendedor || row.vendedor === params.vendedor)
          && (window.__hidden[key] || []).indexOf(row.id) === -1;
      });
    });
  };
  window.__delete = function (id) {
    return respond("delete", function () {
      rows = rows.filter(function (row) { return row.id !== id; });
    });
  };
  window.__release = function (key, fails) { window.__mode[key] = "ok"; window.__waiting[key](fails); };
  window.__client = new Query.QueryClient({
    defaultOptions: { queries: { staleTime: 900000, retryDelay: 1, refetchOnWindowFocus: false } }
  });
  var session = { expires: "2099-01-01T00:00:00.000Z", user: { id: "1", role: "admin", permissions: [] } };
  ReactDOMClient.createRoot(document.getElementById("root")).render(
    h(Theme, null,
      h(SessionProvider, { session: session, refetchOnWindowFocus: false },
        h(Query.QueryClientProvider, { client: window.__client }, h(List), h(Toaster)))));
`;

type Mode = Record<string, "ok" | "hold" | "fail" | "reject">;
interface HarnessWindow {
  __mode: Mode;
  __hidden: Record<string, number[]>;
  __requests: string[];
  __exports: string[];
  __release: (key: string, fails?: boolean) => void;
  __client: {
    invalidateQueries: (filters: { queryKey: string[] }) => Promise<void>;
    getQueriesData: (filters: { queryKey: string[] }) => [unknown, { id: number }[] | undefined][];
  };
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
      "@/src/features/credit-notes/components/CreditNoteList",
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
  // Un fallo al cargar el paquete dejaría la página vacía y sin explicación.
  const loadErrors: string[] = [];
  page.on("pageerror", (error) => loadErrors.push(error.message));
  await page.goto(`${ORIGIN}/finance/credit-notes${search}`);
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
const hide = (page: Page, hidden: Record<string, number[]>) =>
  page.evaluate((next) => {
    (window as unknown as HarnessWindow).__hidden = next;
  }, hidden);
const forgetRequests = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as HarnessWindow).__requests = [];
  });
const release = (page: Page, key: string, fails = false) =>
  page.evaluate(
    ([k, f]) => (window as unknown as HarnessWindow).__release(k as string, f as boolean),
    [key, fails],
  );
const invalidate = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as HarnessWindow).__client.invalidateQueries({ queryKey: ["credit-notes"] }),
  );
/** Ids de cada variante en caché, con el filtro de vendedor (o "all") como clave. */
const cachedIds = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(
      (window as unknown as HarnessWindow).__client
        .getQueriesData({ queryKey: ["credit-notes", "list"] })
        .map(([key, data]) => [
          String((key as [string, string, { vendedor?: number }])[2].vendedor ?? "all"),
          data?.map((row) => row.id),
        ]),
    ),
  );
/** La URL cambia sin tocar la barra (un diálogo modal la cubre), como con Atrás. */
const changeUrl = (page: Page, search: string) =>
  page.evaluate((next) => history.replaceState(null, "", next), search);

const csv = (page: Page) => page.getByRole("button", { name: "Exportar notas de crédito a Excel" });
const pdf = (page: Page) => page.getByRole("button", { name: "Exportar notas de crédito a PDF" });
// `includeHidden`: un diálogo modal oculta la tabla a la accesibilidad.
const folio = (page: Page, text: string) =>
  page.getByRole("button", { name: `Ver acciones de ${text}`, includeHidden: true });
const vendedor = (page: Page) => page.getByLabel("Vendedor", { exact: true });
const optionsErrors = (page: Page) =>
  page.getByRole("alert").filter({ hasText: "No se pudieron cargar las opciones" });
const chooseAction = async (page: Page, note: string, action: string) => {
  await folio(page, note).click();
  await page.getByRole("menuitem", { name: action }).click();
};

test.describe("consultas del listado de notas de crédito", () => {
  test("sin filtros, la lista y las opciones comparten una petición", async ({ page }) => {
    await open(page);
    await expect(folio(page, "NC-3")).toBeVisible();
    await expect(vendedor(page).locator("option")).toHaveText(["Todos los vendedores", "Ana", "Beto"]);
    expect((await state(page)).requests).toEqual(["all"]);

    await forgetRequests(page);
    await invalidate(page);
    expect((await state(page)).requests).toEqual(["all"]);
  });

  test("solo con un filtro sale una segunda petición, y las opciones no se reducen", async ({ page }) => {
    await open(page);
    await expect(folio(page, "NC-3")).toBeVisible();
    await vendedor(page).selectOption("8");
    await expect(folio(page, "NC-1")).toHaveCount(0);
    expect(new URL(page.url()).search).toBe("?vendedor=8");
    await expect(vendedor(page).locator("option")).toHaveText(["Todos los vendedores", "Ana", "Beto"]);
    expect((await state(page)).requests).toEqual(["8", "all"]);

    await page.getByRole("button", { name: "Limpiar filtros" }).click();
    await expect(folio(page, "NC-1")).toBeVisible();
    expect((await state(page)).requests).toEqual(["8", "all"]);
  });

  test("con cambios rápidos queda el último filtro, aunque el anterior responda después", async ({ page }) => {
    await open(page);
    await expect(folio(page, "NC-3")).toBeVisible();
    await setMode(page, { "7": "hold", "8": "hold" });
    await vendedor(page).selectOption("7");
    await vendedor(page).selectOption("8");
    await expect(csv(page)).toBeDisabled();
    await expect(pdf(page)).toBeDisabled();

    await release(page, "8");
    await expect(folio(page, "NC-1")).toHaveCount(0);
    await release(page, "7");
    await expect.poll(() => cachedIds(page)).toEqual({ all: [1, 2, 3], "7": [1, 2], "8": [3] });
    await expect(folio(page, "NC-1")).toHaveCount(0);

    await csv(page).click();
    await expect.poll(async () => (await state(page)).exports.length).toBe(1);
    const [exported] = (await state(page)).exports;
    expect(exported).toContain("NC-3");
    expect(exported).not.toContain("NC-1");
  });

  test("con la URL ya en otro filtro, el clic se rechaza en lugar de exportar lo anterior", async ({ page }) => {
    await open(page);
    await expect(folio(page, "NC-3")).toBeVisible();
    // El `replaceState` del prototipo no avisa: la URL cambió y el render aún no.
    await page.evaluate(() => History.prototype.replaceState.call(history, null, "", "?vendedor=8"));
    await csv(page).click();
    await expect(page.getByText("Las notas de crédito aún se están actualizando")).toBeVisible();
    expect((await state(page)).exports).toEqual([]);
  });

  test("un 400 muestra el motivo del campo y no se reintenta", async ({ page }) => {
    await open(page, { search: "?vendedor=8", mode: { "8": "reject" } });
    await expect(page.getByText("Debe ser un entero válido.")).toBeVisible();
    expect((await state(page)).requests).toEqual(["8", "all"]);
  });

  test("si fallan las dos, Reintentar recupera las dos", async ({ page }) => {
    await open(page, { search: "?vendedor=8", mode: { all: "fail", "8": "fail" } });
    await expect(page.getByText("Error al cargar las notas de crédito")).toBeVisible();
    await expect(optionsErrors(page)).toHaveCount(2);
    await expect(csv(page)).toBeDisabled();

    await setMode(page, {});
    await forgetRequests(page);
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(folio(page, "NC-3")).toBeVisible();
    await expect(optionsErrors(page)).toHaveCount(0);
    await expect(csv(page)).toBeEnabled();
    expect((await state(page)).requests).toEqual(["8", "all"]);
  });

  test("si falla la lista completa, Actualizar datos recupera las opciones", async ({ page }) => {
    await open(page, { search: "?vendedor=8", mode: { all: "fail" } });
    await expect(folio(page, "NC-3")).toBeVisible();
    await expect(optionsErrors(page)).toHaveCount(2);

    await setMode(page, {});
    await page.getByRole("button", { name: "Actualizar datos" }).click();
    await expect(optionsErrors(page)).toHaveCount(0);
    await expect(vendedor(page).locator("option")).toHaveText(["Todos los vendedores", "Ana", "Beto"]);
  });

  test("si una actualización falla, quedan las filas y se pueden exportar", async ({ page }) => {
    await open(page);
    await expect(folio(page, "NC-3")).toBeVisible();
    await setMode(page, { all: "fail" });
    await invalidate(page);
    await expect(page.getByText("Mostrando datos anteriores")).toBeVisible();
    await expect(folio(page, "NC-3")).toBeVisible();
    await expect(csv(page)).toBeEnabled();
  });
});

test.describe("borrar un borrador con un filtro puesto", () => {
  const startDelete = async (page: Page) => {
    await open(page);
    await expect(folio(page, "NC-1")).toBeVisible();
    await vendedor(page).selectOption("7");
    await expect(folio(page, "NC-3")).toHaveCount(0);
    await setMode(page, { delete: "hold" });
    await chooseAction(page, "NC-1", "Eliminar borrador");
    await page.getByRole("button", { name: "Eliminar permanentemente" }).click();
    // Antes de la respuesta ya salió de las dos variantes, y el diálogo sigue abierto.
    await expect(folio(page, "NC-1")).toHaveCount(0);
    expect(await cachedIds(page)).toEqual({ all: [2, 3], "7": [2] });
    await expect(page.getByRole("button", { name: "Eliminando..." })).toBeVisible();
  };

  test("sale de las dos listas sin esperar la respuesta", async ({ page }) => {
    await startDelete(page);
    await release(page, "delete");
    await expect(page.getByText("Borrador eliminado correctamente")).toBeVisible();
    await expect(page.getByText("Eliminar Borrador")).toHaveCount(0);
    expect(await cachedIds(page)).toEqual({ all: [2, 3], "7": [2] });
  });

  test("si falla, vuelve a las dos", async ({ page }) => {
    await startDelete(page);
    await release(page, "delete", true);
    await expect(folio(page, "NC-1")).toBeVisible();
    expect(await cachedIds(page)).toEqual({ all: [1, 2, 3], "7": [1, 2] });
  });
});

// El texto del diálogo nombra la nota, así que también prueba que conserva sus datos.
const dialog = (page: Page) =>
  page.locator('[role="dialog"], [role="alertdialog"]').filter({ hasText: "NC-1" });

for (const action of ["Ver detalle", "Emitir nota", "Cancelar nota"]) {
  test.describe(`diálogo de «${action}»`, () => {
    const openDialog = async (page: Page) => {
      await chooseAction(page, "NC-1", action);
      await expect(dialog(page)).toHaveCount(1);
    };

    test("sigue abierto si el filtro cambia y la deja fuera", async ({ page }) => {
      await open(page);
      await openDialog(page);
      await setMode(page, { "8": "hold" });
      await changeUrl(page, "?vendedor=8");
      await expect(dialog(page)).toHaveCount(1);
      await release(page, "8");
      await expect(folio(page, "NC-1")).toHaveCount(0);
      await expect(dialog(page)).toHaveCount(1);
    });

    test("sigue abierto si el filtro nuevo falla", async ({ page }) => {
      await open(page);
      await openDialog(page);
      await setMode(page, { "8": "fail" });
      await changeUrl(page, "?vendedor=8");
      await expect(page.getByText("Error al cargar las notas de crédito")).toBeAttached();
      await expect(dialog(page)).toHaveCount(1);
    });

    test("sigue abierto con la lista completa desactualizada", async ({ page }) => {
      // La lista completa es anterior a la nota; la filtrada sí la trae.
      await open(page, { search: "?vendedor=7" });
      await expect(folio(page, "NC-1")).toBeVisible();
      await hide(page, { all: [1] });
      await invalidate(page);
      expect(await cachedIds(page)).toEqual({ all: [2, 3], "7": [1, 2] });
      await openDialog(page);
      await invalidate(page);
      await expect(dialog(page)).toHaveCount(1);
      // Y si además el filtro nuevo falla, tampoco se cierra.
      await setMode(page, { "8": "fail" });
      await changeUrl(page, "?vendedor=8");
      await expect(page.getByText("Error al cargar las notas de crédito")).toBeAttached();
      await expect(dialog(page)).toHaveCount(1);
    });

    test("sigue abierto si la lista completa nunca cargó y el filtro cambia", async ({ page }) => {
      await open(page, { search: "?vendedor=7", mode: { all: "fail" } });
      await expect(folio(page, "NC-1")).toBeVisible();
      await expect(optionsErrors(page)).toHaveCount(2);
      await openDialog(page);
      await changeUrl(page, "?vendedor=8");
      await expect(folio(page, "NC-1")).toHaveCount(0);
      await expect(dialog(page)).toHaveCount(1);
    });

    test("se cierra si las dos listas cargaron sin ella, y no se reabre solo", async ({ page }) => {
      await open(page, { search: "?vendedor=7" });
      await expect(folio(page, "NC-1")).toBeVisible();
      await openDialog(page);
      await hide(page, { all: [1], "7": [1] });
      await invalidate(page);
      await expect(dialog(page)).toHaveCount(0);

      await hide(page, {});
      await invalidate(page);
      await expect(folio(page, "NC-1")).toBeVisible();
      await expect(dialog(page)).toHaveCount(0);
    });
  });
}
