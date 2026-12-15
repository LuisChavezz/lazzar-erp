import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1003: las consultas, la exportación, el borrado y los diálogos del listado
 * de notas de crédito. Mismo arnés que `invoice-list-queries.spec.ts`: monta en
 * Chromium la `CreditNoteList` REAL, con su hook, la barra, la tabla y las
 * confirmaciones reales. Solo se sustituyen las peticiones, la navegación de
 * Next, el formulario de alta, el contenido del detalle y el PDF.
 *
 * Los diálogos leen la nota de `["credit-note-detail", id]` y solo se cierran si
 * el servidor confirma que ya no existe: aquí se prueban con las listas viejas,
 * en carga o con error.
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
    exports.getNotaCredito = function (id) { return window.__detail(id); };
    exports.emitirNotaCredito = function (id) { return window.__emit(id); };
    exports.timbrarNotaCredito = function (id) { return window.__stamp(id); };
    exports.cancelarNotaCredito = function (args) { return window.__cancel(args.id, args.motivo); };
  `,
  "@/src/features/invoicing/services/actions": `
    exports.getInvoiceDetail = function (id) {
      return Promise.resolve({ id: id, folio: "F-" + id, activo: true, estatus: "Emitida" });
    };
  `,
  "@/src/features/invoicing/hooks/useInvoiceRetrieveFresh": `
    exports.useInvoiceRetrieveFresh = function () { return { data: undefined }; };
    exports.invoiceRetrieveFreshOptions = function (id) { return { queryKey: ["invoice-detail", id] }; };
  `,
  "@/src/features/credit-notes/components/CreditNoteInvoiceStep": `
    exports.CreditNoteInvoiceStep = function () { return null; };
  `,
  "@/src/features/credit-notes/components/CreditNoteForm": `
    exports.__esModule = true; exports.default = function () { return null; };
  `,
  "@/src/features/credit-notes/components/CreditNoteDetailDialog": `
    var React = require("react");
    var useStamp = require("@/src/features/credit-notes/hooks/useStampNotaCredito").useStampNotaCredito;
    exports.CreditNoteDetailDialog = function (props) {
      var nota = props.nota;
      var stamp = useStamp(nota.id).stamp;
      return React.createElement("div", { role: "dialog" },
        "Detalle de " + nota.folio + " · " + nota.estatus + " · " + nota.vendedor_nombre
          + " · CFDI " + nota.cfdi_uuid,
        React.createElement("button", { onClick: function () { props.onOpenChange(false); } }, "Cerrar detalle"),
        nota.estatus === "Borrador"
          && React.createElement("button", { onClick: props.onEmitir }, "Emitir desde el detalle"),
        nota.estatus === "Emitida"
          && React.createElement("button", { onClick: function () { stamp(); } }, "Timbrar desde el detalle"));
    };
  `,
  // El paquete no pasa por el React Compiler: sin él, las columnas cambiarían en
  // cada render y remontarían las celdas, con lo que un menú abierto se cerraría.
  // Aquí son estables, como en la app (los filtros de encabezado se prueban en
  // `credit-note-list-filters.spec.ts`).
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
  // El archivo se guarda en la página en lugar de descargarse.
  "@/src/utils/downloadBlob": `
    exports.downloadBlob = function (blob) {
      blob.text().then(function (text) { window.__exports.push(text); });
    };
  `,
};

/**
 * Backend simulado: filtra por `vendedor`. `__mode[clave]` decide la respuesta
 * de cada petición (`"all"` sin filtros, el id del vendedor, `"delete"` o
 * `"detail"`): `hold` la retiene hasta `__release(clave)`, `fail` responde con
 * error, `reject`, con un 400 por campo y `missing`, con un 404. `afterAction`
 * es el modo que toma el detalle en cuanto el servidor aplica una acción.
 * `__hidden[clave]` son los ids que esa lista no trae. El detalle no trae el
 * vendedor, como el backend.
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
  var useDialogNota = window.__modules[8].useCreditNoteDialogNota;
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
  window.__hidden = window.__initialHidden || {};
  var respond = function (key, answer) {
    if (window.__mode[key] === "fail") return Promise.reject(new Error("500"));
    if (window.__mode[key] === "reject") {
      return Promise.reject(new AxiosError("400", "ERR_BAD_REQUEST", undefined, undefined, {
        status: 400, data: { vendedor: "Debe ser un entero válido." }
      }));
    }
    if (window.__mode[key] === "missing") {
      return Promise.reject(new AxiosError("404", "ERR_BAD_REQUEST", undefined, undefined, {
        status: 404, data: { detail: "No encontrado." }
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
  window.__details = [];
  window.__detail = function (id) {
    window.__details.push(id);
    return respond("detail", function () {
      var row = Object.assign({}, rows.find(function (item) { return item.id === id; }));
      delete row.vendedor;
      delete row.vendedor_nombre;
      return row;
    });
  };
  var applyAction = function (id, values) {
    rows = rows.map(function (row) { return row.id === id ? Object.assign({}, row, values) : row; });
    if (window.__mode.afterAction) window.__mode.detail = window.__mode.afterAction;
    // Como el backend: sin vendedor. Y con un total que no debe pisar al del detalle.
    var result = Object.assign({}, rows.find(function (row) { return row.id === id; }), { folio: "OTRO" });
    delete result.vendedor;
    delete result.vendedor_nombre;
    return Promise.resolve(result);
  };
  window.__emit = function (id) { return applyAction(id, { estatus: "Emitida" }); };
  window.__stamp = function (id) { return applyAction(id, { cfdi_uuid: "UUID-1" }); };
  window.__cancels = [];
  window.__cancel = function (id, motivo) {
    window.__cancels.push([id, motivo]);
    return applyAction(id, { estatus: "Cancelada" });
  };
  window.__rename = function (id, folio) {
    rows = rows.map(function (row) { return row.id === id ? Object.assign({}, row, { folio: folio }) : row; });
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
  // Solo el hook, con la fecha de la fila que se le pase.
  var Probe = function (props) {
    var result = useDialogNota(1, { row: nota(1, 7, "Ana"), updatedAt: props.updatedAt });
    return h("output", null, result.nota.estatus + " · " + result.nota.vendedor_nombre);
  };
  window.__probe = function (updatedAt) {
    var root = document.body.appendChild(document.createElement("div"));
    ReactDOMClient.createRoot(root).render(
      h(Query.QueryClientProvider, { client: window.__client }, h(Probe, { updatedAt: updatedAt })));
  };
`;

type Mode = Record<string, "ok" | "hold" | "fail" | "reject" | "missing">;
interface HarnessWindow {
  __mode: Mode;
  __hidden: Record<string, number[]>;
  __requests: string[];
  __details: number[];
  __cancels: [number, string][];
  __rename: (id: number, folio: string) => void;
  __probe: (updatedAt: number) => void;
  __exports: string[];
  __release: (key: string, fails?: boolean) => void;
  __client: {
    invalidateQueries: (filters: { queryKey: string[] }) => Promise<void>;
    getQueryState: (key: unknown[]) => { fetchStatus: string; error: Error | null } | undefined;
    setQueryData: (key: unknown[], data: unknown, options: { updatedAt: number }) => void;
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
      "@/src/features/credit-notes/hooks/useCreditNoteDialogNota",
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
/** Como `hide`, pero desde la primera carga. */
const hideOnLoad = (page: Page, hidden: Record<string, number[]>) =>
  page.addInitScript((value) => {
    (window as unknown as { __initialHidden: unknown }).__initialHidden = value;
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

/** Invalida el detalle del diálogo, como una mutación. */
const invalidateDetail = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as HarnessWindow).__client.invalidateQueries({ queryKey: ["credit-note-detail"] }),
  );
/** Deja una lectura de hace un minuto en caché, como las acciones (`fetchFreshNotaCredito`). */
const cacheOldDetail = (page: Page, estatus: string) =>
  page.evaluate((value) => {
    (window as unknown as HarnessWindow).__client.setQueryData(
      ["credit-note-detail", 1],
      { id: 1, folio: "NC-1", estatus: value },
      { updatedAt: Date.now() - 60_000 },
    );
  }, estatus);
const tableBody = (page: Page) => page.locator("tbody");
const refreshButton = (page: Page) => page.getByRole("button", { name: "Actualizar datos" });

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

  test("con un filtro, Actualizar datos también relee la lista completa", async ({ page }) => {
    await hideOnLoad(page, { all: [1] });
    await open(page, { search: "?vendedor=7" });
    await expect(folio(page, "NC-1")).toBeVisible();
    expect(await cachedIds(page)).toEqual({ all: [2, 3], "7": [1, 2] });

    await hide(page, {});
    await forgetRequests(page);
    await page.getByRole("button", { name: "Actualizar datos" }).click();
    await expect.poll(async () => (await state(page)).requests).toEqual(["7", "all"]);
    await expect.poll(() => cachedIds(page)).toEqual({ all: [1, 2, 3], "7": [1, 2] });

    // Al limpiar los filtros, la nota que se acaba de ver sigue ahí.
    await page.getByRole("button", { name: "Limpiar filtros" }).click();
    await expect(folio(page, "NC-3")).toBeVisible();
    await expect(folio(page, "NC-1")).toBeVisible();
  });

  test("Actualizar datos muestra progreso hasta que terminan las dos listas", async ({ page }) => {
    await open(page, { search: "?vendedor=7" });
    await expect(folio(page, "NC-1")).toBeVisible();
    await expect(refreshButton(page)).toBeEnabled();
    await setMode(page, { all: "hold" });
    await forgetRequests(page);
    await refreshButton(page).click();
    await expect.poll(async () => (await state(page)).requests).toEqual(["7", "all"]);
    // La filtrada ya respondió; la completa, no.
    await expect(refreshButton(page)).toBeDisabled();
    await page.waitForTimeout(300);
    await expect(refreshButton(page)).toBeDisabled();
    await release(page, "all");
    await expect(refreshButton(page)).toBeEnabled();
  });

  test("si falla un filtro, Reintentar solo repite lo que falló", async ({ page }) => {
    await open(page, { search: "?vendedor=8", mode: { "8": "fail" } });
    await expect(page.getByText("Error al cargar las notas de crédito")).toBeVisible();
    await setMode(page, {});
    await forgetRequests(page);
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(folio(page, "NC-3")).toBeVisible();
    expect((await state(page)).requests).toEqual(["8"]);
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

test.describe("borrar mientras carga otro filtro", () => {
  test("solo se bloquean las filas: la barra sigue disponible", async ({ page }) => {
    await open(page);
    await expect(folio(page, "NC-1")).toBeVisible();
    await expect(tableBody(page)).not.toHaveAttribute("inert");
    await setMode(page, { "8": "hold" });
    await vendedor(page).selectOption("8");
    await expect(tableBody(page)).toHaveAttribute("inert");
    await expect(tableBody(page)).toHaveAttribute("aria-busy", "true");
    await expect(folio(page, "NC-1").click({ timeout: 500 })).rejects.toThrow();

    const search = page.getByPlaceholder(/^Buscar folio/);
    await search.fill("NC-2");
    await expect(folio(page, "NC-1")).toHaveCount(0);
    await expect(folio(page, "NC-2")).toHaveCount(1);
    await search.fill("");
    const columns = page.locator("[aria-controls][aria-expanded]").filter({ has: page.locator("svg") });
    await columns.first().click();
    await expect(page.getByText("Motivo", { exact: true })).toBeVisible();
    await columns.first().click();
    await forgetRequests(page);
    await refreshButton(page).click();
    await expect.poll(async () => (await state(page)).requests).toEqual(["all"]);
    await page.getByRole("button", { name: "+ Nueva nota" }).click();
    await expect(page.getByRole("dialog", { name: /Nueva Nota de Crédito/ })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(tableBody(page)).toHaveAttribute("inert");

    await release(page, "8");
    await expect(tableBody(page)).not.toHaveAttribute("inert");
    await folio(page, "NC-3").click();
    await expect(page.getByRole("menuitem", { name: "Ver detalle" })).toBeVisible();
  });

  for (const action of ["Ver detalle", "Emitir nota", "Cancelar nota", "Eliminar borrador"]) {
    test(`un menú ya abierto tampoco deja «${action}»`, async ({ page }) => {
      await open(page);
      await folio(page, "NC-1").click();
      await setMode(page, { "8": "hold" });
      await changeUrl(page, "?vendedor=8");
      await expect(tableBody(page)).toHaveAttribute("inert");
      await page.getByRole("menuitem", { name: action }).click();
      await expect(page.getByText("Espera a que termine de cargar el filtro.")).toBeVisible();
      await expect(page.locator('[role="dialog"], [role="alertdialog"]')).toHaveCount(0);
    });
  }

  test("la confirmación se cierra al terminar el borrado, sin esperar al filtro", async ({ page }) => {
    await open(page);
    await expect(folio(page, "NC-1")).toBeVisible();
    await setMode(page, { "8": "hold" });
    await chooseAction(page, "NC-1", "Eliminar borrador");
    await changeUrl(page, "?vendedor=8");
    await page.getByRole("button", { name: "Eliminar permanentemente" }).click();
    await expect(page.getByText("Borrador eliminado correctamente")).toBeVisible();
    await expect(page.getByText("Eliminar Borrador")).toHaveCount(0);
    await expect(tableBody(page)).toHaveAttribute("inert");

    // El filtro sigue cargando y, como su lectura pudo ser anterior, se repite.
    await forgetRequests(page);
    await release(page, "8");
    await expect(folio(page, "NC-3")).toHaveCount(1);
    await expect.poll(async () => (await state(page)).requests).toEqual(["8"]);
  });

  test("el borrado no detiene la primera carga del filtro", async ({ page }) => {
    await open(page);
    await expect(folio(page, "NC-1")).toBeVisible();
    await setMode(page, { "8": "hold", delete: "hold" });
    // La confirmación ya estaba abierta cuando cambió el filtro.
    await chooseAction(page, "NC-1", "Eliminar borrador");
    await changeUrl(page, "?vendedor=8");
    await page.getByRole("button", { name: "Eliminar permanentemente" }).click();
    await expect(page.getByRole("button", { name: "Eliminando..." })).toBeVisible();

    // El DELETE sigue en vuelo, pero el filtro sí carga.
    await release(page, "8");
    await expect(folio(page, "NC-1")).toHaveCount(0);
    await expect(folio(page, "NC-3")).toHaveCount(1);
    expect(await cachedIds(page)).toEqual({ all: [2, 3], "8": [3] });

    await release(page, "delete");
    await expect(page.getByText("Borrador eliminado correctamente")).toBeVisible();
  });
});

// El texto del diálogo nombra la nota, así que también prueba que conserva sus datos.
const dialogs = (page: Page) => page.locator('[role="dialog"], [role="alertdialog"]');
const dialog = (page: Page) => dialogs(page).filter({ hasText: "NC-1" });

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

    test("sigue abierto aunque las dos listas carguen sin ella", async ({ page }) => {
      await hideOnLoad(page, { all: [1] });
      await open(page, { search: "?vendedor=7" });
      await expect(folio(page, "NC-1")).toBeVisible();
      await openDialog(page);
      await changeUrl(page, "?vendedor=8");
      await expect(folio(page, "NC-3")).toHaveCount(1);
      expect(await cachedIds(page)).toEqual({ all: [2, 3], "7": [1, 2], "8": [3] });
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

    test("sigue abierto si su lectura falla por otra causa que un 404", async ({ page }) => {
      await open(page, { mode: { detail: "fail" } });
      await openDialog(page);
      await expect
        .poll(() => page.evaluate(() => (window as unknown as HarnessWindow).__details.length))
        .toBeGreaterThan(0);
      await invalidateDetail(page);
      await expect(dialog(page)).toHaveCount(1);
    });

    test("se cierra con un 404, dice por qué y quita la fila; después se puede reabrir", async ({ page }) => {
      await open(page);
      // Con una lectura previa, la entrada (y su 404) sigue en caché al cerrar.
      await cacheOldDetail(page, "Borrador");
      await openDialog(page);
      await setMode(page, { detail: "missing" });
      await hide(page, { all: [1] });
      await invalidateDetail(page);
      await expect(dialogs(page)).toHaveCount(0);
      await expect(page.getByText("La nota NC-1 ya no existe o no tienes acceso a ella.")).toBeVisible();
      await expect(folio(page, "NC-1")).toHaveCount(0);

      // El 404 anterior sigue en caché, pero la nota volvió: manda la lectura nueva.
      await setMode(page, {});
      await hide(page, {});
      await invalidate(page);
      await expect(folio(page, "NC-1")).toBeVisible();
      await openDialog(page);
      await invalidateDetail(page);
      await expect(dialog(page)).toHaveCount(1);
    });
  });
}

test("un 404, reabrir y luego un 500: el diálogo sigue abierto con el motivo escrito", async ({ page }) => {
  await open(page, { mode: { detail: "missing" } });
  await expect(folio(page, "NC-1")).toBeVisible();
  // Una acción previa dejó la entrada en caché: su 404 sobrevive al cierre.
  await cacheOldDetail(page, "Borrador");
  await chooseAction(page, "NC-1", "Cancelar nota");
  await expect(page.getByText("La nota NC-1 ya no existe o no tienes acceso a ella.")).toBeVisible();
  await expect(dialogs(page)).toHaveCount(0);

  // La fila sigue en la lista y se reabre; esta vez la lectura queda en curso.
  await setMode(page, { detail: "hold" });
  await chooseAction(page, "NC-1", "Cancelar nota");
  await dialog(page).getByRole("textbox").fill("Se duplicó la nota");
  await setMode(page, { detail: "fail" });
  await page.evaluate(() => {
    const harness = window as unknown as HarnessWindow & { __waiting: Record<string, (fails: boolean) => void> };
    harness.__waiting.detail(true);
  });
  const failed = () =>
    page.evaluate(() => {
      const query = (window as unknown as HarnessWindow).__client.getQueryState(["credit-note-detail", 1]);
      return [query?.fetchStatus, query?.error?.message];
    });
  await expect.poll(failed).toEqual(["idle", "500"]);
  await expect(dialog(page).getByRole("textbox")).toHaveValue("Se duplicó la nota");
});

test("una lista completa vieja no cierra la cancelación ni borra el motivo escrito", async ({ page }) => {
  await hideOnLoad(page, { all: [1] });
  await open(page, { search: "?vendedor=7" });
  await chooseAction(page, "NC-1", "Cancelar nota");
  await dialog(page).getByRole("textbox").fill("Se duplicó la nota");
  await changeUrl(page, "?vendedor=8");
  await expect(folio(page, "NC-3")).toHaveCount(1);
  await expect(dialog(page).getByRole("textbox")).toHaveValue("Se duplicó la nota");
});

test.describe("estado de la nota en el detalle", () => {
  const detail = (page: Page) => dialogs(page).filter({ hasText: "Detalle de NC-1" });
  const emitFromDetail = async (page: Page) => {
    await detail(page).getByRole("button", { name: "Emitir desde el detalle" }).click();
    await page.getByRole("button", { name: "Emitir nota" }).click();
  };

  test("abre con la fila, sin esperar su lectura, y conserva el vendedor al llegar", async ({ page }) => {
    await open(page, { mode: { detail: "hold" } });
    await chooseAction(page, "NC-1", "Ver detalle");
    await expect(detail(page)).toContainText("Borrador · Ana");
    await release(page, "detail");
    await invalidateDetail(page);
    await expect(detail(page)).toContainText("Borrador · Ana");
    expect(await page.evaluate(() => (window as unknown as HarnessWindow).__details)).toEqual([1, 1]);
  });

  test("se actualiza al emitir mientras carga un filtro", async ({ page }) => {
    await open(page);
    await chooseAction(page, "NC-1", "Ver detalle");
    await setMode(page, { "8": "hold" });
    await changeUrl(page, "?vendedor=8");
    await expect(tableBody(page)).toHaveAttribute("inert");
    await emitFromDetail(page);
    // El filtro sigue retenido: la tabla aún muestra las filas anteriores, pero
    // la confirmación ya se cerró.
    await expect(detail(page)).toContainText("Emitida · Ana");
    await expect(detail(page).getByRole("button", { name: "Emitir desde el detalle" })).toHaveCount(0);
    await expect(dialogs(page)).toHaveCount(1);
    await expect(tableBody(page)).toHaveAttribute("inert");
    await release(page, "8");
    await expect(detail(page)).toContainText("Emitida · Ana");
  });

  test("se actualiza al emitir aunque ninguna lista traiga la nota", async ({ page }) => {
    await open(page, { search: "?vendedor=7", mode: { all: "fail" } });
    await expect(optionsErrors(page)).toHaveCount(2);
    await chooseAction(page, "NC-1", "Ver detalle");
    await changeUrl(page, "?vendedor=8");
    await expect(folio(page, "NC-1")).toHaveCount(0);
    await emitFromDetail(page);
    await expect(detail(page)).toContainText("Emitida · Ana");
  });

  test("tras emitir y timbrar se actualiza aunque falle su relectura, y solo en estatus y CFDI", async ({ page }) => {
    await open(page);
    await chooseAction(page, "NC-1", "Ver detalle");
    await expect(detail(page)).toContainText("Borrador · Ana · CFDI null");
    await setMode(page, { afterAction: "fail" });
    await emitFromDetail(page);
    await expect(detail(page)).toContainText("NC-1 · Emitida · Ana · CFDI null");
    await expect(page.getByText("Mostrando datos anteriores")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(1);

    await setMode(page, { afterAction: "fail" });
    await detail(page).getByRole("button", { name: "Timbrar desde el detalle" }).click();
    await expect(page.getByText(/timbrada. UUID UUID-1/)).toBeVisible();
    await expect(detail(page)).toContainText("NC-1 · Emitida · Ana · CFDI UUID-1");
  });

  test("sin la fecha de la fila, una lectura vieja en caché tampoco la pisa", async ({ page }) => {
    await open(page, { mode: { detail: "hold" } });
    await expect(folio(page, "NC-1")).toBeVisible();
    await cacheOldDetail(page, "Cancelada");
    await page.evaluate(() => (window as unknown as HarnessWindow).__probe(0));
    await expect(page.locator("output")).toHaveText("Borrador · Ana");
    // La lectura de esta apertura sí cuenta.
    await page.evaluate(() =>
      (window as unknown as HarnessWindow).__client.setQueryData(
        ["credit-note-detail", 1],
        { id: 1, estatus: "Emitida" },
        { updatedAt: 1 },
      ),
    );
    await expect(page.locator("output")).toHaveText("Emitida · Ana");
  });

  test("una lectura vieja en caché no pisa la fila con la que se abre", async ({ page }) => {
    await open(page, { mode: { detail: "hold" } });
    await expect(folio(page, "NC-1")).toBeVisible();
    await cacheOldDetail(page, "Cancelada");
    await chooseAction(page, "NC-1", "Ver detalle");
    await expect(detail(page)).toContainText("Borrador · Ana");
  });
});

test("la confirmación de emitir conserva el folio con el que se abrió", async ({ page }) => {
  await open(page);
  await chooseAction(page, "NC-1", "Emitir nota");
  await expect(dialog(page)).toContainText("¿Deseas emitir la nota NC-1?");
  await page.evaluate(() => (window as unknown as HarnessWindow).__rename(1, "OTRO-FOLIO"));
  await invalidate(page);
  await invalidateDetail(page);
  await expect(folio(page, "OTRO-FOLIO")).toHaveCount(1);
  await expect(dialog(page)).toContainText("¿Deseas emitir la nota NC-1?");
});

/**
 * Una acción termina y enseguida se abre otro diálogo de la MISMA nota. En la
 * pasada de render en que se abre, `useDialogRecord` aún trae la copia de la
 * apertura anterior (`useDialogSession` ajusta en render): lo que se copie en
 * esa pasada no debe salir de ahí (EC-1006, pólizas).
 */
test.describe("otra acción sobre el MISMO registro", () => {
  const goneToast = (page: Page) => page.getByText(/ya no existe o no tienes acceso/);
  const cancels = (page: Page) =>
    page.evaluate(() => (window as unknown as HarnessWindow).__cancels);
  const detailOf = (page: Page) => dialogs(page).filter({ hasText: "Detalle de NC-1" });
  const cancelOf = (page: Page) =>
    dialogs(page).filter({ hasText: "La nota NC-1 quedará como Cancelada" });
  const emitFromRow = async (page: Page) => {
    await chooseAction(page, "NC-1", "Emitir nota");
    await expect(dialog(page)).toContainText("¿Deseas emitir la nota NC-1?");
    await page.getByRole("button", { name: "Emitir nota" }).click();
    await expect(page.getByText("Nota de crédito emitida correctamente")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
  };
  const cancelFromRow = async (page: Page) => {
    await chooseAction(page, "NC-1", "Cancelar nota");
    await expect(cancelOf(page)).toHaveCount(1);
    await page.waitForTimeout(100);
    await expect(cancelOf(page)).toHaveCount(1);
    await expect(goneToast(page)).toHaveCount(0);
    await cancelOf(page).getByRole("textbox").fill("Se duplicó");
    await cancelOf(page).getByRole("button", { name: "Cancelar nota" }).click();
    await expect(page.getByText("Nota de crédito cancelada correctamente")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
  };

  test("emitir y enseguida cancelar: la cancelación sigue abierta, nombra la nota y cancela una vez", async ({ page }) => {
    await open(page);
    await emitFromRow(page);
    await cancelFromRow(page);
    expect(await cancels(page)).toEqual([[1, "Se duplicó"]]);
    await expect(goneToast(page)).toHaveCount(0);
  });

  test("emitir y enseguida ver detalle: abre con «Emitida», sigue abierto y timbra una vez", async ({ page }) => {
    await open(page);
    await emitFromRow(page);
    await chooseAction(page, "NC-1", "Ver detalle");
    await expect(detailOf(page)).toContainText("NC-1 · Emitida · Ana");
    await page.waitForTimeout(100);
    await expect(dialogs(page)).toHaveCount(1);
    await expect(detailOf(page)).toContainText("NC-1 · Emitida · Ana");
    await expect(detailOf(page).getByRole("button", { name: "Emitir desde el detalle" })).toHaveCount(0);
    await expect(goneToast(page)).toHaveCount(0);
    await detailOf(page).getByRole("button", { name: "Timbrar desde el detalle" }).click();
    await expect(detailOf(page)).toContainText("CFDI UUID-1");
    await expect(dialogs(page)).toHaveCount(1);
  });

  test("cancelar y enseguida ver detalle: abre con «Cancelada» y sin acciones", async ({ page }) => {
    await open(page);
    await cancelFromRow(page);
    await chooseAction(page, "NC-1", "Ver detalle");
    await expect(detailOf(page)).toContainText("NC-1 · Cancelada · Ana");
    await page.waitForTimeout(100);
    await expect(dialogs(page)).toHaveCount(1);
    await expect(detailOf(page)).toContainText("NC-1 · Cancelada · Ana");
    await expect(detailOf(page).getByRole("button", { name: /desde el detalle/ })).toHaveCount(0);
    await expect(goneToast(page)).toHaveCount(0);
    expect(await cancels(page)).toEqual([[1, "Se duplicó"]]);
  });

  // La confirmación de emitir copia su etiqueta (`emitSession`) en la MISMA
  // pasada en que `useDialogRecord` se abre: sin la fila de la apertura anterior.
  test("tras ver el detalle y cerrarlo, la confirmación de emitir nombra el folio actual", async ({ page }) => {
    await open(page);
    await chooseAction(page, "NC-1", "Ver detalle");
    await expect(detailOf(page)).toContainText("Borrador · Ana");
    await expect
      .poll(() => page.evaluate(() => (window as unknown as HarnessWindow).__details))
      .toEqual([1]);
    await detailOf(page).getByRole("button", { name: "Cerrar detalle" }).click();
    await expect(dialogs(page)).toHaveCount(0);
    // Otra sesión le cambió el folio; la lista se relee, el detalle (cerrado) no.
    await page.evaluate(() => (window as unknown as HarnessWindow).__rename(1, "NC-77"));
    await invalidate(page);
    await expect(folio(page, "NC-77")).toHaveCount(1);
    await chooseAction(page, "NC-77", "Emitir nota");
    await expect(dialogs(page)).toHaveCount(1);
    await expect(dialogs(page)).toContainText("¿Deseas emitir la nota NC-77?");
  });
});
