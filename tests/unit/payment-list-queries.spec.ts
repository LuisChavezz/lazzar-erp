import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";

/**
 * EC-1004: las consultas, la exportación, los diálogos, la cancelación y el alta
 * del listado de pagos. Mismo arnés que `credit-note-list-queries.spec.ts`:
 * monta en Chromium la `PaymentList` REAL, con su hook, la barra, la tabla, el
 * detalle, la cancelación con motivo y la mutación de alta reales. Solo se
 * sustituyen las peticiones, la navegación de Next, los catálogos del alta (su
 * formulario es el real), el botón del PDF y el archivo.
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
  "@/src/features/payments/services/actions": `
    exports.getPagos = function (params) { return window.__request(params || {}); };
    exports.getPago = function (id) { return window.__detail(id); };
    exports.cancelarPago = function (id, motivo) { return window.__cancel(id, motivo); };
    exports.createPago = function (submission) { return window.__create(submission); };
    exports.getMovimientosByPago = function () { return window.__movimientos(); };
    exports.getCuentasPorPagar = function () { return window.__cxps(); };
  `,
  "@/src/features/suppliers/hooks/useSuppliers": `
    var suppliers = [{ id: 8, nombre: "BETO" }];
    exports.useSuppliers = function () { return { suppliers: suppliers, isLoading: false, isInitialError: false }; };
  `,
  "@/src/features/bank-accounts/hooks/useBankAccounts": `
    var bankAccounts = [{ id: 3, alias: "BBVA", banco_nombre: "BBVA", moneda: 1, moneda_codigo: "MXN", activo: true }];
    exports.useBankAccounts = function () {
      return { bankAccounts: bankAccounts, hasLoaded: true, isLoading: false, isError: false };
    };
  `,
  "@/src/features/payments/components/PagoPdfButton": `
    exports.PagoPdfButton = function () { return null; };
  `,
  // El paquete no pasa por el React Compiler: sin él, las columnas cambiarían en
  // cada render y remontarían las celdas, con lo que un menú abierto se cerraría.
  // Aquí son estables, como en la app (los filtros de encabezado se prueban en
  // `finance-payables-filters.spec.ts`).
  "@/src/components/withHeaderFilters": `
    var stable;
    exports.withHeaderFilters = function (columns) { return (stable = stable || columns); };
  `,
  "@/src/features/auth/components/SessionRecoveryProvider": `
    exports.useSessionRecovery = function () { return { phase: "idle" }; };
  `,
  "@/src/utils/listPdfBlob": `
    exports.compactListPdfProps = function (options, rows) {
      return { brand: options.brand, title: options.title, rows: rows.length };
    };
    exports.generateListPdfBlob = function (props) {
      window.__pdfs.push(props);
      return Promise.resolve(new Blob([]));
    };
  `,
  // El archivo se guarda en la página en lugar de descargarse.
  "@/src/utils/downloadBlob": `
    exports.downloadBlob = function (blob, name) {
      blob.text().then(function (text) { window.__exports.push({ name: name, text: text }); });
    };
  `,
};

/**
 * Backend simulado: filtra por `proveedor` y fechas. `__mode[clave]` decide la
 * respuesta de cada petición (`"all"` sin filtros, el id del proveedor,
 * `"fechas"`, `"detail"`, `"movimientos"`, `"cxp"`, `"cancel"` o `"create"`): `hold` la
 * retiene hasta `__release(clave)`, `fail` responde con error, `reject`, con un
 * 400 por campo, `missing`, con un 404 y `cut` aplica el cambio pero se corta
 * sin respuesta. Una lista retenida responde con las filas de cuando
 * SALIÓ, como un servidor lento. `afterCancel` es el modo que toman todas las
 * lecturas en cuanto el servidor cancela. `__hidden[clave]` son los ids que esa
 * lista no trae. `cancelar/` y el alta responden sin moneda ni folios.
 *
 * El alta es idempotente como la de nucleo-erp (EC-1031): guarda cada envío
 * (`__submissions`: la `Idempotency-Key` y el cuerpo TAL CUAL llegó) y, con una
 * clave ya usada, responde el pago que creó en su estado actual sin crear otro.
 * `__createPlan` son las respuestas de los siguientes envíos antes del modo:
 * `"lost"` (sin respuesta y sin crear nada), `"error"` (un error que no es de
 * HTTP) o `{ status, data }`.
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

  var linea = function (id, cxp, folio, importe) {
    return {
      id: id, pago: 1, cxp: cxp, importe_aplicado: importe, observaciones: null,
      created_at: null, factura_proveedor_folio: folio
    };
  };
  var pago = function (id, proveedor, nombre, values) {
    return Object.assign({
      id: id, empresa: 1, proveedor: proveedor, proveedor_nombre: nombre, cuenta_bancaria: 3,
      cuenta_bancaria_alias: "BBVA", sucursal: 1, sucursal_nombre: "MATRIZ", sucursal_codigo: "MTZ",
      fecha_pago: "2026-11-10", metodo_pago: "Transferencia", referencia: "REF-" + id,
      referencia_operacion: null, total_pagado: "100.00", estatus: "Aplicado", observaciones: null,
      activo: true, pago_detalles: [linea(id * 10, id * 100, "F-" + id, "100.00")],
      moneda: 1, moneda_nombre: "MXN", motivo_cancelacion: "", fecha_cancelacion: null,
      cancelado_por: null, cancelado_por_nombre: null
    }, values);
  };
  var rows = [
    pago(1, 7, "ANA", {
      moneda: 2, moneda_nombre: "USD", total_pagado: "300.00", cuenta_bancaria_alias: "CUENTA DLS",
      // Desordenadas y con una CxP sin folio: la primera es la línea 11.
      pago_detalles: [linea(13, 103, null, "50.00"), linea(11, 101, "F-A", "150.00"), linea(12, 102, "F-B", "100.00")]
    }),
    pago(2, 7, "ANA", { fecha_pago: "2026-11-20" }),
    pago(3, 8, "BETO", { estatus: "Borrador", pago_detalles: [] })
  ].concat(Array.from({ length: window.__extraRows }, function (_, i) {
    return pago(100 + i, 8, "BETO", { total_pagado: String(1000 + i) + ".00" });
  }));
  window.__exports = [];
  window.__pdfs = [];
  window.__requests = [];
  window.__cancels = [];
  window.__details = [];
  window.__waiting = {};
  window.__hidden = window.__initialHidden;
  var httpError = function (status, data) {
    return new AxiosError(String(status), "ERR_BAD_REQUEST", undefined, undefined, { status: status, data: data });
  };
  var respond = function (key, answer, rejection) {
    var mode = window.__mode[key];
    if (mode === "fail") return Promise.reject(new Error("500"));
    if (mode === "reject") return Promise.reject(httpError(400, rejection));
    if (mode === "cut") {
      answer();
      return Promise.reject(new AxiosError("Network Error", "ERR_NETWORK"));
    }
    if (mode === "missing") return Promise.reject(httpError(404, { detail: "No encontrado." }));
    if (mode !== "hold") return Promise.resolve(answer());
    return new Promise(function (resolve, reject) {
      (window.__waiting[key] = window.__waiting[key] || []).push(function (status) {
        status ? reject(httpError(status, {})) : resolve(answer());
      });
    });
  };
  window.__request = function (params) {
    var key = params.proveedor
      ? String(params.proveedor)
      : params.fecha_inicio || params.fecha_fin ? "fechas" : "all";
    window.__requests.push(JSON.stringify(params));
    var result = rows.filter(function (row) {
      return (!params.proveedor || row.proveedor === params.proveedor)
        && (!params.fecha_inicio || row.fecha_pago >= params.fecha_inicio)
        && (!params.fecha_fin || row.fecha_pago <= params.fecha_fin)
        && (window.__hidden[key] || []).indexOf(row.id) === -1;
    });
    return respond(key, function () { return result; }, { fecha_fin: "No puede ser anterior a fecha_inicio." });
  };
  window.__detail = function (id) {
    window.__details.push(id);
    var row = rows.find(function (item) { return item.id === id; });
    return respond("detail", function () { return Object.assign({}, row); });
  };
  var withoutReadFields = function (row) {
    var result = Object.assign({}, row, {
      pago_detalles: row.pago_detalles.map(function (line) {
        var copy = Object.assign({}, line);
        delete copy.factura_proveedor_folio;
        return copy;
      })
    });
    delete result.moneda;
    delete result.moneda_nombre;
    return result;
  };
  window.__cancel = function (id, motivo) {
    window.__cancels.push([id, motivo]);
    return respond("cancel", function () {
      window.__setValues(id, {
        estatus: "Cancelado", motivo_cancelacion: motivo, fecha_cancelacion: "2026-12-01T10:00:00-06:00",
        cancelado_por: 4, cancelado_por_nombre: "Ana Ruiz"
      });
      if (window.__mode.afterCancel) {
        ["all", "7", "8", "detail"].forEach(function (key) { window.__mode[key] = window.__mode.afterCancel; });
      }
      return withoutReadFields(rows.find(function (row) { return row.id === id; }));
    }, { estatus: "El documento ya está cancelado." });
  };
  window.__movimientosEstatus = "Pendiente";
  window.__movimientos = function () {
    return respond("movimientos", function () {
      return [{
        id: 1, fecha: "2026-11-10", concepto: "Movimiento del pago", importe: "300.00",
        tipo_movimiento: "Cargo", estatus: window.__movimientosEstatus
      }];
    });
  };
  window.__cxpReads = 0;
  window.__cxps = function () {
    window.__cxpReads += 1;
    return respond("cxp", function () {
      return [{
        id: 900, factura_proveedor_folio: "F-9", saldo: "500.00", moneda_id: 1, moneda_codigo: "MXN",
        estatus: "Pendiente", fecha_vencimiento: null
      }];
    });
  };
  window.__creates = 0;
  window.__submissions = [];
  window.__createPlan = [];
  var createdByKey = {};
  window.__create = function (submission) {
    window.__creates += 1;
    window.__submissions.push(submission);
    var plan = window.__createPlan.shift();
    if (plan) {
      return Promise.reject(
        plan === "lost" ? new AxiosError("Network Error", "ERR_NETWORK")
            : plan === "error" ? new Error("fallo del cliente")
            : httpError(plan.status, plan.data)
      );
    }
    return respond("create", function () {
      var done = createdByKey[submission.key];
      if (done) return withoutReadFields(rows.find(function (row) { return row.id === done; }));
      var created = pago(9, 8, "BETO");
      rows = [created].concat(rows);
      createdByKey[submission.key] = created.id;
      return withoutReadFields(created);
    }, { proveedor: ["No es válido."] });
  };
  window.__countRows = function (id) {
    return rows.filter(function (row) { return row.id === id; }).length;
  };
  window.__setValues = function (id, values) {
    rows = rows.map(function (row) { return row.id === id ? Object.assign({}, row, values) : row; });
  };
  // Responde a todas las peticiones retenidas de esa clave; con status, con ese error.
  window.__release = function (key, status) {
    window.__mode[key] = "ok";
    (window.__waiting[key] || []).splice(0).forEach(function (answer) { answer(status); });
  };
  window.__client = new Query.QueryClient({
    defaultOptions: { queries: { staleTime: 900000, retryDelay: 1, refetchOnWindowFocus: false } }
  });
  var session = { expires: "2099-01-01T00:00:00.000Z", user: window.__user };
  ReactDOMClient.createRoot(document.getElementById("root")).render(
    h(Theme, null,
      h(SessionProvider, { session: session, refetchOnWindowFocus: false },
        h(Query.QueryClientProvider, { client: window.__client }, h(List), h(Toaster)))));
`;

type Mode = Record<string, "ok" | "hold" | "fail" | "reject" | "missing" | "cut">;
interface HarnessWindow {
  __mode: Mode;
  __hidden: Record<string, number[]>;
  __requests: string[];
  __details: number[];
  __cancels: [number, string][];
  __creates: number;
  __submissions: { key: string; body: string }[];
  __createPlan: unknown[];
  __countRows: (id: number) => number;
  __cxpReads: number;
  __movimientosEstatus: string;
  __exports: { name: string; text: string }[];
  __pdfs: { brand: string; title: string; rows: number }[];
  __setValues: (id: number, values: Record<string, unknown>) => void;
  __release: (key: string, status?: number) => void;
  __client: {
    invalidateQueries: (filters: { queryKey: string[] }) => Promise<void>;
    getQueriesData: (filters: { queryKey: string[] }) => [unknown[], { id: number }[] | undefined][];
  };
}

interface OpenOptions {
  search?: string;
  mode?: Mode;
  hidden?: Record<string, number[]>;
  /** Sin ellos, la sesión es de un administrador. */
  permissions?: string[];
  extraRows?: number;
}

const ORIGIN = "http://harness.test";
let script: string | undefined;

const open = async (
  page: Page,
  { search = "", mode = {}, hidden = {}, permissions, extraRows = 0 }: OpenOptions = {},
) => {
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "next-auth/react",
      "react-hot-toast",
      "@radix-ui/themes",
      "@/src/features/payments/components/PaymentList",
      "axios",
    ],
    { aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" }, stubs: STUBS },
  );
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const user = { id: "1", role: permissions ? "user" : "admin", permissions: permissions ?? [] };
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${inline(
    `window.__mode = ${JSON.stringify(mode)};
     window.__initialHidden = ${JSON.stringify(hidden)};
     window.__user = ${JSON.stringify(user)};
     window.__extraRows = ${extraRows};`,
  )}${inline(script)}${inline(HARNESS)}</body></html>`;
  await page.route(`${ORIGIN}/**`, (route) =>
    route.request().url().includes("/api/auth/")
      ? route.fulfill({ status: 200, contentType: "application/json", body: "{}" })
      : route.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
  // Un fallo al cargar el paquete dejaría la página vacía y sin explicación.
  const loadErrors: string[] = [];
  page.on("pageerror", (error) => loadErrors.push(error.message));
  await page.goto(`${ORIGIN}/finance/payments${search}`);
  expect(loadErrors).toEqual([]);
};

const state = (page: Page) =>
  page.evaluate(() => {
    const harness = window as unknown as HarnessWindow;
    return {
      requests: [...harness.__requests].sort(),
      exports: harness.__exports,
      pdfs: harness.__pdfs,
      cancels: harness.__cancels,
      creates: harness.__creates,
      cxpReads: harness.__cxpReads,
      details: harness.__details,
    };
  });
const countRequests = async (page: Page, params: string) =>
  (await state(page)).requests.filter((request) => request === params).length;
const setMode = (page: Page, mode: Mode) =>
  page.evaluate((next) => {
    (window as unknown as HarnessWindow).__mode = next;
  }, mode);
const hide = (page: Page, hidden: Record<string, number[]>) =>
  page.evaluate((next) => {
    (window as unknown as HarnessWindow).__hidden = next;
  }, hidden);
/** Cambia el pago en el servidor, como otra sesión. */
const setValues = (page: Page, id: number, values: Record<string, unknown>) =>
  page.evaluate(
    ([target, next]) =>
      (window as unknown as HarnessWindow).__setValues(
        target as number,
        next as Record<string, unknown>,
      ),
    [id, values] as const,
  );
const forgetRequests = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as HarnessWindow).__requests = [];
  });
const release = (page: Page, key: string, status?: number) =>
  page.evaluate(
    ([k, s]) => (window as unknown as HarnessWindow).__release(k as string, s as number | undefined),
    [key, status] as const,
  );
const invalidate = (page: Page, key: string) =>
  page.evaluate(
    (k) => (window as unknown as HarnessWindow).__client.invalidateQueries({ queryKey: [k] }),
    key,
  );
/** Ids de cada variante en caché, con sus filtros como clave. */
const cachedIds = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(
      (window as unknown as HarnessWindow).__client
        .getQueriesData({ queryKey: ["pagos", "list"] })
        .map(([key, data]) => [JSON.stringify(key[2]), data?.map((row) => row.id)]),
    ),
  );
/** La URL cambia sin tocar la barra (un diálogo modal la cubre), como con Atrás. */
const changeUrl = (page: Page, search: string) =>
  page.evaluate((next) => history.replaceState(null, "", next), search);

const ALL = "{}";
const P7 = '{"proveedor":7}';
const P8 = '{"proveedor":8}';

const tableBody = (page: Page) => page.locator("tbody").first();
// `includeHidden`: un diálogo modal oculta la tabla a la accesibilidad.
const menu = (page: Page, id: number) =>
  page.getByRole("button", { name: `Ver acciones de #${id}`, exact: true, includeHidden: true });
const row = (page: Page, id: number) => page.locator("tbody tr").filter({ has: menu(page, id) });
const search = (page: Page) => page.getByPlaceholder(/^Buscar pago/);
const refreshButton = (page: Page) => page.getByRole("button", { name: "Actualizar datos" });
const csv = (page: Page) => page.getByRole("button", { name: "Exportar pagos a Excel" });
const pdf = (page: Page) => page.getByRole("button", { name: "Exportar pagos a PDF" });
const proveedor = (page: Page) => page.getByLabel("Proveedor", { exact: true });
const optionsError = (page: Page) =>
  page.getByRole("alert").filter({ hasText: "No se pudieron cargar las opciones" });
const dialogs = (page: Page) => page.locator('[role="dialog"], [role="alertdialog"]');
/** El texto nombra el pago, así que también prueba que el diálogo conserva sus datos. */
const dialog = (page: Page) => dialogs(page).filter({ hasText: "#1" });
const chooseAction = async (page: Page, id: number, action: string) => {
  await menu(page, id).click();
  await page.getByRole("menuitem", { name: action }).click();
};

test.describe("consultas del listado de pagos", () => {
  test("sin filtros, la lista y las opciones comparten una petición", async ({ page }) => {
    await open(page);
    await expect(menu(page, 3)).toBeVisible();
    await expect(proveedor(page).locator("option")).toHaveText(["Todos los proveedores", "ANA", "BETO"]);
    expect((await state(page)).requests).toEqual([ALL]);

    // Las mutaciones de CxP invalidan `["pagos"]`: alcanza a la lista.
    await forgetRequests(page);
    await invalidate(page, "pagos");
    expect((await state(page)).requests).toEqual([ALL]);
  });

  test("con un proveedor sale una segunda petición, y las opciones no se reducen", async ({ page }) => {
    await open(page);
    await expect(menu(page, 3)).toBeVisible();
    await proveedor(page).selectOption("8");
    await expect(menu(page, 1)).toHaveCount(0);
    expect(new URL(page.url()).search).toBe("?proveedor=8");
    await expect(proveedor(page).locator("option")).toHaveText(["Todos los proveedores", "ANA", "BETO"]);
    expect((await state(page)).requests).toEqual([P8, ALL].sort());

    await page.getByRole("button", { name: "Limpiar filtros" }).click();
    await expect(menu(page, 1)).toBeVisible();
    expect((await state(page)).requests).toEqual([P8, ALL].sort());
  });

  test("las fechas viajan con los nombres del backend", async ({ page }) => {
    await open(page, { search: "?fecha_inicio=2026-11-20&fecha_fin=2026-11-20" });
    await expect(menu(page, 2)).toBeVisible();
    await expect(menu(page, 1)).toHaveCount(0);
    expect((await state(page)).requests).toEqual(
      [ALL, '{"fecha_inicio":"2026-11-20","fecha_fin":"2026-11-20"}'].sort(),
    );
    await expect(page.getByLabel("Pagados desde")).toHaveValue("2026-11-20");
  });

  test("un proveedor no numérico en la URL nunca se envía", async ({ page }) => {
    await open(page, { search: "?proveedor=abc" });
    await expect(menu(page, 1)).toBeVisible();
    expect((await state(page)).requests).toEqual([ALL]);
    await expect(proveedor(page)).toHaveValue("");
  });

  test("con cambios rápidos queda el último filtro, aunque el anterior responda después", async ({ page }) => {
    await open(page);
    await expect(menu(page, 3)).toBeVisible();
    await setMode(page, { "7": "hold", "8": "hold" });
    await proveedor(page).selectOption("7");
    await proveedor(page).selectOption("8");
    await expect(csv(page)).toBeDisabled();
    await expect(pdf(page)).toBeDisabled();

    await release(page, "8");
    await expect(menu(page, 1)).toHaveCount(0);
    await release(page, "7");
    await expect.poll(() => cachedIds(page)).toEqual({ [ALL]: [1, 2, 3], [P7]: [1, 2], [P8]: [3] });
    await expect(menu(page, 1)).toHaveCount(0);
  });

  test("un 400 muestra el motivo del campo y no se reintenta", async ({ page }) => {
    await open(page, { search: "?proveedor=8", mode: { "8": "reject" } });
    await expect(page.getByText("No puede ser anterior a fecha_inicio.")).toBeVisible();
    expect((await state(page)).requests).toEqual([P8, ALL].sort());
  });

  test("si fallan las dos, Reintentar recupera las dos", async ({ page }) => {
    await open(page, { search: "?proveedor=8", mode: { all: "fail", "8": "fail" } });
    await expect(page.getByText("Error al cargar los pagos")).toBeVisible();
    await expect(optionsError(page)).toHaveCount(1);
    await expect(csv(page)).toBeDisabled();

    await setMode(page, {});
    await forgetRequests(page);
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(menu(page, 3)).toBeVisible();
    await expect(optionsError(page)).toHaveCount(0);
    expect((await state(page)).requests).toEqual([P8, ALL].sort());
  });

  test("si solo falla el filtro, Reintentar no repite la lista completa", async ({ page }) => {
    await open(page, { search: "?proveedor=8", mode: { "8": "fail" } });
    await expect(page.getByText("Error al cargar los pagos")).toBeVisible();
    await setMode(page, {});
    await forgetRequests(page);
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(menu(page, 3)).toBeVisible();
    expect((await state(page)).requests).toEqual([P8]);
  });

  test("Actualizar datos relee las dos y muestra progreso hasta que terminan", async ({ page }) => {
    await open(page, { search: "?proveedor=7" });
    await expect(menu(page, 1)).toBeVisible();
    await expect(refreshButton(page)).toBeEnabled();
    await setMode(page, { all: "hold" });
    await forgetRequests(page);
    await refreshButton(page).click();
    await expect.poll(async () => (await state(page)).requests).toEqual([P7, ALL].sort());
    await page.waitForTimeout(300);
    await expect(refreshButton(page)).toBeDisabled();
    await release(page, "all");
    await expect(refreshButton(page)).toBeEnabled();
  });

  test("si una actualización falla, quedan las filas y se pueden exportar", async ({ page }) => {
    await open(page);
    await expect(menu(page, 3)).toBeVisible();
    await setMode(page, { all: "fail" });
    await invalidate(page, "pagos");
    await expect(page.getByText("Mostrando datos anteriores")).toBeVisible();
    await expect(menu(page, 3)).toBeVisible();
    await expect(csv(page)).toBeEnabled();
  });
});

test.describe("filas y exportación", () => {
  test("la fila muestra la primera factura, «+N» y la moneda de la cuenta", async ({ page }) => {
    await open(page);
    await expect(row(page, 1)).toContainText("F-A+2");
    await expect(row(page, 1).getByTitle("F-B, CxP #103")).toBeVisible();
    await expect(row(page, 1)).toContainText(/USD\s300\.00/);
    await expect(row(page, 2)).toContainText("$100.00");
    await expect(row(page, 3)).toContainText("Sin factura");
  });

  test("el primer clic en «Pago» pone los más recientes arriba", async ({ page }) => {
    await open(page);
    await expect(menu(page, 1)).toBeVisible();
    await page.locator("th").getByText("Pago", { exact: true }).click();
    const ids = page.locator("tbody").first().getByRole("button", { name: /^Ver acciones de/ });
    await expect(ids).toHaveText([/#3/, /#2/, /#1/]);
  });

  test("la búsqueda encuentra lo que está oculto", async ({ page }) => {
    await open(page);
    await expect(menu(page, 3)).toBeVisible();
    const found = [["F-B", 1], ["CxP #103", 1], ["REF-2", 2], ["USD", 1], ["Borrador", 3]] as const;
    for (const [term, id] of found) {
      await search(page).fill(term);
      await expect(page.locator("tbody tr"), term).toHaveCount(1);
      await expect(menu(page, id), term).toHaveCount(1);
    }
  });

  test("exporta todas las filas filtradas y ordenadas, sin paginar", async ({ page }) => {
    await open(page, { extraRows: 30 });
    await expect(menu(page, 1)).toBeVisible();
    await search(page).fill("BETO");
    await expect(menu(page, 1)).toHaveCount(0);
    // Solo se ve una página de las 31.
    await expect(page.locator("tbody tr")).toHaveCount(20);
    await page.locator("th").getByText("Total", { exact: true }).click();

    await csv(page).click();
    await expect.poll(async () => (await state(page)).exports.length).toBe(1);
    const { name, text } = (await state(page)).exports[0];
    expect(name).toMatch(/^pagos.*\.csv$/);
    const totals = text
      .split("\n")
      .slice(1)
      .map((line) => Number(line.split(",").at(-2)));
    expect(totals).toHaveLength(31);
    const ascending = totals[0] < totals[1];
    expect(totals).toEqual([...totals].sort((a, b) => (ascending ? a - b : b - a)));

    await pdf(page).click();
    await expect
      .poll(async () => (await state(page)).pdfs)
      .toEqual([{ brand: "ERP LAZZAR · Finanzas", title: "Pagos a proveedor", rows: 31 }]);
  });

  test("con la URL ya en otro filtro, el clic se rechaza en lugar de exportar lo anterior", async ({ page }) => {
    await open(page);
    await expect(menu(page, 3)).toBeVisible();
    // El `replaceState` del prototipo no avisa: la URL cambió y el render aún no.
    await page.evaluate(() => History.prototype.replaceState.call(history, null, "", "?proveedor=8"));
    await csv(page).click();
    await expect(page.getByText("Los pagos aún se están actualizando")).toBeVisible();
    expect((await state(page)).exports).toEqual([]);
  });
});

test.describe("mientras carga otro filtro", () => {
  test("solo se bloquean las filas: la barra y el alta siguen disponibles", async ({ page }) => {
    await open(page);
    await expect(menu(page, 1)).toBeVisible();
    await expect(tableBody(page)).not.toHaveAttribute("inert");
    await setMode(page, { "8": "hold" });
    await proveedor(page).selectOption("8");
    await expect(tableBody(page)).toHaveAttribute("inert");
    await expect(tableBody(page)).toHaveAttribute("aria-busy", "true");
    await expect(refreshButton(page)).toBeEnabled();
    await search(page).fill("F-2");
    await expect(menu(page, 1)).toHaveCount(0);
    await search(page).fill("");
    await page.getByRole("button", { name: "+ Nuevo pago" }).click();
    const createDialog = page.getByRole("dialog", { name: /Registrar Pago/ });
    await expect(createDialog).toBeVisible();
    // Con el botón: Escape desde un `<select>` (el primer campo) no cierra (EC-922).
    await createDialog.getByRole("button", { name: "Cerrar" }).last().click();
    await expect(createDialog).toHaveCount(0);

    await release(page, "8");
    await expect(tableBody(page)).not.toHaveAttribute("inert");
    await chooseAction(page, 3, "Ver detalle");
    await expect(dialogs(page)).toHaveCount(1);
  });

  for (const action of ["Ver detalle", "Cancelar pago"]) {
    test(`un menú ya abierto tampoco deja «${action}»`, async ({ page }) => {
      await open(page);
      await menu(page, 1).click();
      await setMode(page, { "8": "hold" });
      await changeUrl(page, "?proveedor=8");
      await expect(tableBody(page)).toHaveAttribute("inert");
      await page.getByRole("menuitem", { name: action }).click();
      await expect(page.getByText("Espera a que termine de cargar el filtro.")).toBeVisible();
      await expect(dialogs(page)).toHaveCount(0);
      expect((await state(page)).details).toEqual([]);
    });
  }
});

for (const action of ["Ver detalle", "Cancelar pago"]) {
  test.describe(`diálogo de «${action}»`, () => {
    const openDialog = async (page: Page) => {
      await chooseAction(page, 1, action);
      await expect(dialog(page)).toHaveCount(1);
    };

    test("se relee en cada apertura", async ({ page }) => {
      await open(page);
      await openDialog(page);
      await expect.poll(async () => (await state(page)).details).toEqual([1]);
      await page.keyboard.press("Escape");
      await expect(dialogs(page)).toHaveCount(0);
      await openDialog(page);
      await expect.poll(async () => (await state(page)).details).toEqual([1, 1]);
    });

    test("sigue abierto aunque las dos listas carguen sin el pago", async ({ page }) => {
      await open(page, { search: "?proveedor=7", hidden: { all: [1] } });
      await openDialog(page);
      await changeUrl(page, "?proveedor=8");
      await expect(menu(page, 3)).toHaveCount(1);
      expect(await cachedIds(page)).toEqual({ [ALL]: [2, 3], [P7]: [1, 2], [P8]: [3] });
      await expect(dialog(page)).toHaveCount(1);
    });

    test("sigue abierto si el filtro nuevo falla", async ({ page }) => {
      await open(page);
      await openDialog(page);
      await setMode(page, { "8": "fail" });
      await changeUrl(page, "?proveedor=8");
      await expect(page.getByText("Error al cargar los pagos")).toBeAttached();
      await expect(dialog(page)).toHaveCount(1);
    });

    test("sigue abierto si su lectura falla por otra causa que un 404", async ({ page }) => {
      await open(page, { mode: { detail: "fail" } });
      await openDialog(page);
      await expect.poll(async () => (await state(page)).details.length).toBeGreaterThan(0);
      await invalidate(page, "pago-detail");
      await expect(dialog(page)).toHaveCount(1);
    });

    test("sigue abierto si el pago cambió de estatus por fuera", async ({ page }) => {
      await open(page);
      await openDialog(page);
      await setValues(page, 1, { estatus: "Cancelado" });
      await invalidate(page, "pago-detail");
      await invalidate(page, "pagos");
      await expect(row(page, 1)).toContainText("Cancelado");
      await expect(dialog(page)).toHaveCount(1);
    });

    test("se cierra con un 404, dice por qué y quita la fila; después se puede reabrir", async ({ page }) => {
      await open(page);
      await openDialog(page);
      await setMode(page, { detail: "missing" });
      await hide(page, { all: [1] });
      await invalidate(page, "pago-detail");
      await expect(dialogs(page)).toHaveCount(0);
      await expect(page.getByText("El pago #1 ya no existe o no tienes acceso a él.")).toBeVisible();
      await expect(menu(page, 1)).toHaveCount(0);

      await setMode(page, {});
      await hide(page, {});
      await invalidate(page, "pagos");
      await expect(menu(page, 1)).toBeVisible();
      await openDialog(page);
      await invalidate(page, "pago-detail");
      await expect(dialog(page)).toHaveCount(1);
    });
  });
}

test("un 404 también repite un filtro en su primera carga: el pago no reaparece", async ({ page }) => {
  await open(page, { mode: { detail: "hold" } });
  await chooseAction(page, 1, "Ver detalle");
  await expect(dialog(page)).toHaveCount(1);
  // Esta lectura salió antes de que el pago dejara de existir.
  await setMode(page, { "7": "hold", detail: "missing" });
  await changeUrl(page, "?proveedor=7");
  await expect.poll(() => countRequests(page, P7)).toBe(1);
  await hide(page, { all: [1], "7": [1] });
  // La lectura de la apertura sigue retenida: se suelta y se repite con el 404.
  await page.evaluate(() => {
    const harness = window as unknown as HarnessWindow & { __waiting: Record<string, (() => void)[]> };
    harness.__waiting.detail.splice(0).forEach((answer) => answer());
  });
  await expect
    .poll(async () => {
      await invalidate(page, "pago-detail");
      return dialogs(page).count();
    })
    .toBe(0);
  await expect.poll(() => countRequests(page, P7)).toBe(2);
  await release(page, "7");
  await expect(menu(page, 2)).toBeVisible();
  await expect(menu(page, 1)).toHaveCount(0);
});

test.describe("detalle del pago", () => {
  test("abre con la fila, sin esperar su lectura, y muestra lo que esta traiga", async ({ page }) => {
    await open(page, { mode: { detail: "hold" } });
    await expect(menu(page, 1)).toBeVisible();
    // Cancelado desde otra sesión: la lista de esta no lo sabe.
    await setValues(page, 1, { estatus: "Cancelado", motivo_cancelacion: "Desde otra sesión" });
    await chooseAction(page, 1, "Ver detalle");
    await expect(dialog(page)).toContainText("Aplicado");
    await release(page, "detail");
    await expect(dialog(page)).toContainText("Pago cancelado");
    await expect(dialog(page)).toContainText("Desde otra sesión");
    await expect(row(page, 1)).toContainText("Aplicado");
  });

  test("muestra la moneda, el folio de cada factura y `CxP #N` sin folio", async ({ page }) => {
    await open(page);
    await chooseAction(page, 1, "Ver detalle");
    await expect(dialog(page)).toContainText(/Total pagado\s*USD\s300\.00/);
    await expect(dialog(page)).toContainText(/Moneda\s*USD/);
    const lines = dialog(page).locator("tbody").first().locator("tr");
    // En el orden de la tabla (por id de línea), aunque lleguen desordenadas.
    await expect(lines).toHaveText([/^F-A/, /^F-B/, /^CxP #103/]);
    await expect(lines.filter({ hasText: "F-A" })).toContainText(/CxP #101.*USD\s150\.00/);
    await expect(lines.filter({ hasText: "F-B" })).toContainText(/CxP #102.*USD\s100\.00/);
    // Sin folio, el rótulo ya es la CxP: no se repite.
    await expect(lines.filter({ hasText: "CxP #103" })).toHaveText(/^CxP #103USD\s50\.00—$/);
    await expect(
      dialog(page).locator("tr").filter({ hasText: "Movimiento del pago" }),
    ).toContainText(/USD\s300\.00/);
  });

  test("sin moneda, los importes van sin símbolo", async ({ page }) => {
    await open(page);
    await expect(menu(page, 2)).toBeVisible();
    await setValues(page, 2, { moneda: null, moneda_nombre: null });
    await invalidate(page, "pagos");
    await expect(row(page, 2)).not.toContainText("$");
    await expect(row(page, 2)).toContainText("100.00");
    await chooseAction(page, 2, "Ver detalle");
    await expect(dialogs(page)).toContainText("100.00");
    await expect(dialogs(page)).not.toContainText("$");
  });
});

test.describe("movimientos del pago en el detalle", () => {
  const openDetail = async (page: Page) => {
    await chooseAction(page, 1, "Ver detalle");
    await expect(dialog(page)).toContainText("Movimiento del pago");
  };
  const closeDetail = async (page: Page) => {
    await page.keyboard.press("Escape");
    await expect(dialogs(page)).toHaveCount(0);
  };

  test("se releen en cada apertura, igual que el pago", async ({ page }) => {
    await open(page);
    await openDetail(page);
    await expect(dialog(page)).toContainText("Pendiente");
    await closeDetail(page);
    // Cancelado desde otra sesión.
    await setValues(page, 1, { estatus: "Cancelado" });
    await page.evaluate(() => {
      (window as unknown as HarnessWindow).__movimientosEstatus = "Cancelado";
    });
    await openDetail(page);
    await expect(dialog(page)).toContainText("Pago cancelado");
    await expect(dialog(page)).not.toContainText("Pendiente");
  });

  test("si falla la relectura, quedan los cargados y avisa un toast", async ({ page }) => {
    await open(page);
    await openDetail(page);
    await closeDetail(page);
    await setMode(page, { movimientos: "fail" });
    await openDetail(page);
    await expect(page.getByText("Mostrando datos anteriores")).toBeVisible();
    await expect(dialog(page)).toContainText("Movimiento del pago");
    await expect(dialog(page)).not.toContainText("Error al cargar los movimientos");
  });

  test("si nunca cargaron, la sección muestra el error", async ({ page }) => {
    await open(page, { mode: { movimientos: "fail" } });
    await chooseAction(page, 1, "Ver detalle");
    await expect(dialog(page)).toContainText("Error al cargar los movimientos");
  });
});

test.describe("cancelar un pago", () => {
  const submit = (page: Page) => dialog(page).getByRole("button", { name: "Cancelar pago" });
  const openCancel = async (page: Page, motivo = "Se duplicó") => {
    await chooseAction(page, 1, "Cancelar pago");
    await dialog(page).getByRole("textbox").fill(motivo);
  };

  test("sin motivo no sale la petición", async ({ page }) => {
    await open(page);
    await openCancel(page, "   ");
    await submit(page).click();
    await page.waitForTimeout(200);
    await expect(dialog(page)).toHaveCount(1);
    expect((await state(page)).cancels).toEqual([]);
  });

  test("un doble envío manda una sola petición, y el diálogo no se cierra mientras tanto", async ({ page }) => {
    await open(page, { mode: { cancel: "hold" } });
    await openCancel(page);
    await dialog(page)
      .locator("form")
      .evaluate((form: HTMLFormElement) => {
        form.requestSubmit();
        form.requestSubmit();
      });
    await expect(dialog(page).getByText("Cancelando…")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(1);
    expect((await state(page)).cancels).toEqual([[1, "Se duplicó"]]);
    await release(page, "cancel");
    await expect(page.getByText("Pago cancelado correctamente")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
  });

  test("aunque falle toda relectura, la fila queda cancelada y conserva moneda y facturas", async ({ page }) => {
    await open(page, { mode: { afterCancel: "fail" } });
    await expect(menu(page, 1)).toBeVisible();
    await proveedor(page).selectOption("7");
    await expect(menu(page, 3)).toHaveCount(0);
    await openCancel(page);
    await submit(page).click();
    await expect(page.getByText("Pago cancelado correctamente")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);

    // En la lista filtrada y en la completa.
    for (const clear of [false, true]) {
      if (clear) {
        await page.getByRole("button", { name: "Limpiar filtros" }).click();
        await expect(menu(page, 3)).toBeVisible();
      }
      await expect(row(page, 1)).toContainText("Cancelado");
      await expect(row(page, 1)).toContainText("F-A+2");
      await expect(row(page, 1)).toContainText(/USD\s300\.00/);
    }
    await menu(page, 1).click();
    await expect(page.getByRole("menuitem")).toHaveText(["Ver detalle"]);
  });

  test("si ya estaba cancelado, el 400 avisa, cierra y relee la fila", async ({ page }) => {
    await open(page, { mode: { cancel: "reject" } });
    await openCancel(page);
    await setValues(page, 1, { estatus: "Cancelado" });
    await submit(page).click();
    await expect(page.getByText("El documento ya está cancelado.")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
    await expect(row(page, 1)).toContainText("Cancelado");
  });

  test("un cambio de filtro no borra el motivo escrito", async ({ page }) => {
    await open(page);
    await openCancel(page);
    await changeUrl(page, "?proveedor=8");
    await expect(menu(page, 3)).toHaveCount(1);
    await expect(dialog(page).getByRole("textbox")).toHaveValue("Se duplicó");
  });

  test("un filtro en su primera carga se vuelve a pedir y trae el estatus nuevo", async ({ page }) => {
    await open(page);
    await openCancel(page);
    await setMode(page, { "7": "hold" });
    await changeUrl(page, "?proveedor=7");
    await expect(tableBody(page)).toHaveAttribute("inert");
    await submit(page).click();
    await expect(page.getByText("Pago cancelado correctamente")).toBeVisible();
    await expect.poll(() => countRequests(page, P7)).toBe(2);
    await release(page, "7");
    await expect(tableBody(page)).not.toHaveAttribute("inert");
    await expect(row(page, 1)).toContainText("Cancelado");
  });
});

test.describe("registrar un pago", () => {
  const createDialog = (page: Page) => page.getByRole("dialog", { name: /Registrar Pago/ });
  const submitButton = (page: Page) => createDialog(page).locator('button[type="submit"]');
  /** Con el botón: Escape desde un `<select>` no cierra un diálogo (EC-922). */
  const closeDialog = (page: Page) =>
    createDialog(page).getByRole("button", { name: "Cerrar" }).last().click();
  const fillForm = async (page: Page) => {
    await page.getByRole("button", { name: "+ Nuevo pago" }).click();
    // Paso 1: proveedor y CxP. Paso 2: la cuenta (el primer <select> del paso).
    await createDialog(page).locator("select").nth(0).selectOption("8");
    await createDialog(page).getByRole("button", { name: /F-9/ }).click();
    await createDialog(page).getByRole("button", { name: "Continuar" }).click();
    await createDialog(page).locator("select").nth(0).selectOption("3");
    await expect(createDialog(page)).toContainText("$500.00");
  };
  const create = async (page: Page) => {
    await fillForm(page);
    await submitButton(page).click();
    await expect(page.getByText("Pago registrado correctamente")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
  };

  test("aparece con su moneda y su factura, que la respuesta del alta no trae", async ({ page }) => {
    await open(page);
    await expect(menu(page, 1)).toBeVisible();
    await create(page);
    await expect(row(page, 9)).toContainText("F-9");
    await expect(row(page, 9)).toContainText("$100.00");
  });

  test("un filtro en su primera carga se vuelve a pedir y trae el pago nuevo", async ({ page }) => {
    await open(page);
    await expect(menu(page, 1)).toBeVisible();
    await setMode(page, { "8": "hold" });
    await proveedor(page).selectOption("8");
    await expect(tableBody(page)).toHaveAttribute("inert");
    await create(page);
    await expect.poll(() => countRequests(page, P8)).toBe(2);
    await release(page, "8");
    await expect(menu(page, 9)).toBeVisible();
    expect((await cachedIds(page))[P8]).toEqual([9, 3]);
  });

  test("también si la lista completa aún no había cargado", async ({ page }) => {
    await open(page, { mode: { all: "hold" } });
    await create(page);
    await expect.poll(() => countRequests(page, ALL)).toBe(2);
    await release(page, "all");
    await expect(menu(page, 9)).toBeVisible();
    expect(await cachedIds(page)).toEqual({ [ALL]: [9, 1, 2, 3] });
  });

  test("mientras se guarda, el diálogo no se cierra ni se envía otra vez", async ({ page }) => {
    await open(page, { mode: { create: "hold" } });
    await fillForm(page);
    await createDialog(page)
      .locator("form")
      .evaluate((form: HTMLFormElement) => {
        form.requestSubmit();
        form.requestSubmit();
      });
    await expect.poll(async () => (await state(page)).creates).toBe(1);
    await page.keyboard.press("Escape");
    await expect(createDialog(page)).toBeVisible();
    await closeDialog(page);
    await expect(createDialog(page)).toBeVisible();
    expect((await state(page)).creates).toBe(1);

    await release(page, "create");
    await expect(createDialog(page)).toHaveCount(0);
    await expect(menu(page, 9)).toBeVisible();
  });

  test("con un error de validación, el diálogo se puede volver a cerrar", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "+ Nuevo pago" }).click();
    await createDialog(page).locator("select").nth(0).selectOption("8");
    await createDialog(page).getByRole("button", { name: /F-9/ }).click();
    await createDialog(page).getByRole("button", { name: "Continuar" }).click();
    // La única cuenta en MXN ya viene elegida (EC-1069): el error de validación
    // sale de un importe vacío.
    await expect(createDialog(page).locator("select").nth(0)).toHaveValue("3");
    await createDialog(page).getByLabel("Importe a aplicar").fill("");
    await submitButton(page).click();
    await expect(createDialog(page)).toContainText("El importe es requerido");
    await closeDialog(page);
    await expect(createDialog(page)).toHaveCount(0);
  });

  // EC-1030: un alta sin respuesta queda PENDIENTE en la lista, con su clave y su
  // cuerpo exacto; "Reintentar envío" los reenvía y solo una respuesta
  // definitiva libera el módulo.
  const retryButton = (page: Page) => createDialog(page).getByRole("button", { name: "Reintentar envío" });
  const notice = (page: Page) =>
    createDialog(page).getByRole("alert").filter({ hasText: "el pago pudo haberse registrado" });
  const submissions = (page: Page) =>
    page.evaluate(() => (window as unknown as HarnessWindow).__submissions);
  const planCreate = (page: Page, plan: unknown[]) =>
    page.evaluate((next) => {
      (window as unknown as HarnessWindow).__createPlan = next;
    }, plan);
  /** Cuántas filas del pago creado hay en el servidor (nunca más de una). */
  const createdRows = (page: Page) =>
    page.evaluate(() => (window as unknown as HarnessWindow).__countRows(9));
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  /** ¿Todas las consultas de CxP en caché quedaron invalidadas? */
  const cxpInvalidated = (page: Page) =>
    page.evaluate(() => {
      const client = (window as unknown as {
        __client: { getQueryCache: () => { findAll: (filters: { queryKey: string[] }) => { state: { isInvalidated: boolean } }[] } };
      }).__client;
      const queries = client.getQueryCache().findAll({ queryKey: ["cuentas-por-pagar"] });
      return queries.length > 0 && queries.every((query) => query.state.isInvalidated);
    });
  /** Deja un alta sin respuesta con el diálogo abierto en el Paso 2. */
  const loseResponse = async (page: Page) => {
    await open(page);
    await expect(menu(page, 1)).toBeVisible();
    await fillForm(page);
    await setMode(page, { create: "cut" });
    await submitButton(page).click();
    await expect(notice(page)).toBeVisible();
    await setMode(page, {});
  };
  const reopen = async (page: Page) => {
    await closeDialog(page);
    await expect(createDialog(page)).toHaveCount(0);
    await page.getByRole("button", { name: "+ Nuevo pago" }).click();
    await expect(createDialog(page)).toBeVisible();
  };

  test("sin respuesta: cerrar y reabrir conserva el aviso desde el Paso 1 y no deja capturar otro", async ({ page }) => {
    await loseResponse(page);
    // La relectura de antes ya no existe: el aviso lo resuelve el reenvío.
    await expect(createDialog(page).getByRole("button", { name: "Volver a consultar" })).toHaveCount(0);
    await expect(createDialog(page)).not.toContainText("No se registró ningún pago");
    await expect(submitButton(page)).toBeDisabled();
    await expect(createDialog(page).getByRole("button", { name: "Regresar" })).toBeDisabled();
    await createDialog(page)
      .locator("form")
      .evaluate((form: HTMLFormElement) => form.requestSubmit());

    // Cerrar sigue permitido (decisión de EC-1013), pero ya no borra el bloqueo.
    await reopen(page);
    await expect(notice(page)).toBeVisible();
    await expect(retryButton(page)).toBeEnabled();
    await createDialog(page).locator("select").nth(0).selectOption("8");
    await createDialog(page).getByRole("button", { name: /F-9/ }).click();
    await expect(createDialog(page).getByRole("button", { name: "Continuar" })).toBeDisabled();
    expect(await submissions(page)).toHaveLength(1);
  });

  test("«Reintentar envío» manda la misma clave y el mismo cuerpo; un 201 cierra como el alta normal", async ({ page }) => {
    await loseResponse(page);
    await reopen(page);
    await retryButton(page).click();
    await expect(page.getByText("Pago registrado correctamente")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
    await expect(row(page, 9)).toContainText("F-9");

    const [first, second] = await submissions(page);
    expect(first.key).toMatch(UUID);
    expect(typeof first.body).toBe("string");
    expect(JSON.parse(first.body)).toMatchObject({ proveedor: 8, estatus: "Aplicado" });
    expect(second).toEqual(first);
    expect(await createdRows(page)).toBe(1);

    // Resuelto: el siguiente alta arranca libre.
    await page.getByRole("button", { name: "+ Nuevo pago" }).click();
    await expect(notice(page)).toHaveCount(0);
  });

  test("un 201 del pago ya cancelado lo dice y libera", async ({ page }) => {
    await loseResponse(page);
    await setValues(page, 9, { estatus: "Cancelado" });
    await retryButton(page).click();
    await expect(page.getByText("El pago se registró, pero después fue cancelado.")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
    await page.getByRole("button", { name: "+ Nuevo pago" }).click();
    await expect(notice(page)).toHaveCount(0);
  });

  const RESOLVED: { name: string; reply: { status: number; data: unknown }; shown: string; hidden?: string }[] = [
    {
      name: "409 del pago eliminado",
      reply: { status: 409, data: { detail: "El pago registrado con este envío ya fue eliminado." } },
      shown: "El pago registrado con este envío ya fue eliminado.",
    },
    {
      name: "404 sin acceso",
      reply: { status: 404, data: { detail: "No Pago matches the given query." } },
      shown: "El pago se registró, pero ya no tienes acceso a él.",
      hidden: "No Pago matches",
    },
    {
      name: "400 de la clave",
      reply: {
        status: 400,
        data: { idempotency_key: ["Este pago ya se registró con otros datos. Revisa el listado antes de registrar otro."] },
      },
      shown: "Este pago ya se registró con otros datos. Revisa el listado antes de registrar otro.",
    },
  ];
  for (const { name, reply, shown, hidden } of RESOLVED) {
    test(`reintento con ${name}: lo dice y libera el módulo`, async ({ page }) => {
      await loseResponse(page);
      await planCreate(page, [reply]);
      await retryButton(page).click();
      await expect(page.getByText(shown)).toBeVisible();
      if (hidden) await expect(page.getByText(hidden)).toHaveCount(0);
      // Se registró: el alta se cierra como tras un 201, sin nada listo para reenviar.
      await expect(dialogs(page)).toHaveCount(0);
      await page.getByRole("button", { name: "+ Nuevo pago" }).click();
      await expect(notice(page)).toHaveCount(0);
      await expect(createDialog(page).getByRole("button", { name: "Reintentar envío" })).toHaveCount(0);
    });
  }

  const STILL_PENDING: { name: string; reply: unknown; shown: string }[] = [
    {
      name: "un 409 de otra operación en curso",
      reply: { status: 409, data: ["Otra operación está modificando estos registros en este momento. Intente de nuevo."] },
      shown: "Otra operación está modificando estos registros en este momento. Intente de nuevo.",
    },
    { name: "otro corte", reply: "lost", shown: "Sigue sin llegar la respuesta del servidor." },
    { name: "un 500", reply: { status: 500, data: {} }, shown: "Sigue sin llegar la respuesta del servidor." },
    { name: "un error que no es de HTTP", reply: "error", shown: "No se pudo confirmar el envío." },
    { name: "un 401", reply: { status: 401, data: { detail: "No autenticado." } }, shown: "No se pudo confirmar el envío." },
    { name: "un 403", reply: { status: 403, data: { detail: "Sin permiso." } }, shown: "No se pudo confirmar el envío." },
  ];
  for (const { name, reply, shown } of STILL_PENDING) {
    test(`reintento con ${name}: sigue pendiente y bloqueado`, async ({ page }) => {
      await loseResponse(page);
      await planCreate(page, [reply]);
      await retryButton(page).click();
      await expect(notice(page)).toContainText(shown);
      await expect(retryButton(page)).toBeEnabled();
      await expect(submitButton(page)).toBeDisabled();
      await reopen(page);
      await expect(notice(page)).toBeVisible();

      // Y el siguiente reintento, con la misma clave, lo resuelve.
      await retryButton(page).click();
      await expect(page.getByText("Pago registrado correctamente")).toBeVisible();
      const sent = await submissions(page);
      expect(sent).toHaveLength(3);
      expect(new Set(sent.map((item) => item.key)).size).toBe(1);
      expect(new Set(sent.map((item) => item.body)).size).toBe(1);
      expect(await createdRows(page)).toBe(1);
    });
  }

  test("reintento con otro 409: es definitivo, lo muestra y deja corregir", async ({ page }) => {
    await loseResponse(page);
    await planCreate(page, [{ status: 409, data: { detail: "El periodo contable está cerrado." } }]);
    await retryButton(page).click();
    await expect(createDialog(page)).toContainText("El periodo contable está cerrado.");
    await expect(notice(page)).toHaveCount(0);
    await expect(submitButton(page)).toBeEnabled();
  });

  test("dos 5xx seguidos al reintentar: el aviso sugiere revisar el listado o recargar", async ({ page }) => {
    const hint = "El servidor sigue respondiendo con error.";
    await loseResponse(page);
    await planCreate(page, [{ status: 500, data: {} }, { status: 502, data: {} }]);
    await retryButton(page).click();
    await expect(notice(page)).toContainText("Sigue sin llegar la respuesta del servidor.");
    await expect(notice(page)).not.toContainText(hint);
    await retryButton(page).click();
    await expect(notice(page)).toContainText(hint);
    // Sigue pendiente: el aviso no descarta el envío.
    await expect(submitButton(page)).toBeDisabled();
    await reopen(page);
    await expect(notice(page)).toContainText(hint);
  });

  test("perder la respuesta relee la lista y los saldos, y cada respuesta del reintento también", async ({ page }) => {
    await open(page);
    await expect(menu(page, 1)).toBeVisible();
    await fillForm(page);
    const listBefore = await countRequests(page, ALL);
    await setMode(page, { create: "cut" });
    await submitButton(page).click();
    await expect(notice(page)).toBeVisible();
    await setMode(page, {});
    await expect.poll(() => countRequests(page, ALL)).toBeGreaterThan(listBefore);
    // Nada observa las CxP en el Paso 2: quedan invalidadas y se releen al volver a mostrarse.
    await expect.poll(() => cxpInvalidated(page)).toBe(true);
    // Sin reintentar, la fila del pago que sí se registró ya está en la lista.
    await expect(menu(page, 9)).toHaveCount(1);

    const listAfterLost = await countRequests(page, ALL);
    await planCreate(page, ["lost"]);
    await retryButton(page).click();
    await expect(notice(page)).toContainText("Sigue sin llegar");
    await expect.poll(() => countRequests(page, ALL)).toBeGreaterThan(listAfterLost);
  });

  test("un 400 de saldo al reintentar se reparte en la línea, relee los saldos y libera", async ({ page }) => {
    await loseResponse(page);
    await planCreate(page, [
      { status: 400, data: { pago_detalles: ["Importe 500.00 excede saldo 400.00 de la CxP 900."] } },
    ]);
    await retryButton(page).click();
    // El id de la CxP se reescribe con el folio de su factura, en la línea.
    await expect(createDialog(page)).toContainText("Importe 500.00 excede saldo 400.00 de la factura F-9.");
    await expect(notice(page)).toHaveCount(0);
    await expect(submitButton(page)).toBeEnabled();
    // Nada observa las CxP en el Paso 2: quedan invalidadas y se releen al volver a mostrarse.
    await expect.poll(() => cxpInvalidated(page)).toBe(true);
  });

  test("mientras el reintento viaja, ni Cerrar ni Escape cierran el diálogo", async ({ page }) => {
    await loseResponse(page);
    await reopen(page);
    await setMode(page, { create: "hold" });
    await retryButton(page).click();
    await expect.poll(async () => (await submissions(page)).length).toBe(2);
    await page.keyboard.press("Escape");
    await expect(createDialog(page)).toBeVisible();
    await closeDialog(page);
    await expect(createDialog(page)).toBeVisible();
    await release(page, "create");
    await expect(page.getByText("Pago registrado correctamente")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
  });

  test("un error normal libera la clave: el siguiente envío lleva una nueva", async ({ page }) => {
    await open(page);
    await fillForm(page);
    await planCreate(page, [{ status: 400, data: { proveedor: ["No es válido."] } }]);
    await submitButton(page).click();
    await expect(createDialog(page)).toContainText("No se registró ningún pago");
    await expect(notice(page)).toHaveCount(0);
    await submitButton(page).click();
    await expect(page.getByText("Pago registrado correctamente")).toBeVisible();
    const [first, second] = await submissions(page);
    expect(first.key).toMatch(UUID);
    expect(second.key).toMatch(UUID);
    expect(second.key).not.toBe(first.key);
  });

  test("un 500 del primer envío también queda pendiente", async ({ page }) => {
    await open(page);
    await fillForm(page);
    await planCreate(page, [{ status: 500, data: {} }]);
    await submitButton(page).click();
    await expect(notice(page)).toBeVisible();
    await expect(submitButton(page)).toBeDisabled();
  });

  test("el bloqueo no impide cerrar el formulario", async ({ page }) => {
    await loseResponse(page);
    await closeDialog(page);
    await expect(createDialog(page)).toHaveCount(0);
  });

  test("sin conexión queda pendiente; al volver, «Reintentar envío» lo resuelve", async ({ page, context }) => {
    await open(page);
    await expect(menu(page, 1)).toBeVisible();
    await fillForm(page);
    await setMode(page, { create: "hold" });
    await submitButton(page).click();
    await expect.poll(async () => (await state(page)).creates).toBe(1);
    // La conexión se cae con la petición en curso (sin ella, ni siquiera saldría).
    await context.setOffline(true);
    await release(page, "create", 504);
    await expect(notice(page)).toBeVisible();
    await expect(submitButton(page)).toBeDisabled();

    await context.setOffline(false);
    // Que la conexión vuelva no basta: lo decide el reenvío.
    await expect(submitButton(page)).toBeDisabled();
    await retryButton(page).click();
    await expect(page.getByText("Pago registrado correctamente")).toBeVisible();
    expect(await createdRows(page)).toBe(1);
  });

  test("un rechazo del backend sigue diciendo que no se registró nada y no relee", async ({ page }) => {
    await open(page, { mode: { create: "reject" } });
    await fillForm(page);
    await submitButton(page).click();
    await expect(createDialog(page)).toContainText("No se registró ningún pago");
    expect(await countRequests(page, ALL)).toBe(1);
    await expect(submitButton(page)).toBeEnabled();
  });

  test("desde la página 2 vuelve a la primera para mostrarlo", async ({ page }) => {
    await open(page, { extraRows: 30 });
    await expect(menu(page, 1)).toBeVisible();
    await page.getByRole("button", { name: /siguiente/i }).click();
    await expect(menu(page, 1)).toHaveCount(0);
    await create(page);
    await expect(menu(page, 9)).toBeVisible();
  });
});

test.describe("permisos", () => {
  const items = async (page: Page, id: number) => {
    await menu(page, id).click();
    return page.getByRole("menuitem");
  };

  test("solo lectura: sin alta, con «Ver detalle» y «Cancelar pago» deshabilitado con su motivo", async ({ page }) => {
    await open(page, { permissions: ["R-CONTABILIDAD"] });
    await expect(menu(page, 1)).toBeVisible();
    await expect(page.getByRole("button", { name: "+ Nuevo pago" })).toHaveCount(0);
    await expect(csv(page)).toBeEnabled();
    const menuItems = await items(page, 1);
    const cancel = menuItems.filter({ hasText: "Cancelar pago" });
    await expect(cancel).toHaveAttribute("aria-disabled", "true");
    await expect(cancel).toContainText("No tienes permiso para modificar datos de finanzas.");
    await menuItems.filter({ hasText: "Ver detalle" }).click();
    await expect(dialog(page)).toHaveCount(1);
  });

  test("con escritura pero sin CANCELAR-FIN-PAGOS: hay alta y la cancelación dice qué falta", async ({ page }) => {
    await open(page, { permissions: ["R-CONTABILIDAD", "E-FIN-FACTURAS"] });
    await expect(page.getByRole("button", { name: "+ Nuevo pago" })).toBeVisible();
    const cancel = (await items(page, 1)).filter({ hasText: "Cancelar pago" });
    await expect(cancel).toHaveAttribute("aria-disabled", "true");
    await expect(cancel).toContainText("CANCELAR-FIN-PAGOS");
  });

  test("«Cancelar pago» solo existe en un Aplicado", async ({ page }) => {
    await open(page);
    await expect(await items(page, 3)).toHaveText(["Ver detalle"]);
    await page.keyboard.press("Escape");
    await expect(await items(page, 2)).toHaveText(["Ver detalle", "Cancelar pago"]);
  });
});

/**
 * Una acción termina y enseguida se abre otro diálogo del MISMO pago. En la
 * pasada de render en que se abre, `useDialogRecord` aún trae la copia de la
 * apertura anterior (`useDialogSession` ajusta en render): nada debe decidirse
 * ni copiarse de ahí (EC-1006, pólizas).
 */
test.describe("otra acción sobre el MISMO registro", () => {
  const goneToast = (page: Page) => page.getByText(/ya no existe o no tienes acceso/);
  const cancelDialog = (page: Page) => dialogs(page).filter({ hasText: "El pago #1 quedará como Cancelado" });
  const detailDialog = (page: Page) => dialogs(page).filter({ hasText: "Detalle del Pago" });
  const cancelFromRow = async (page: Page) => {
    await chooseAction(page, 1, "Cancelar pago");
    await expect(cancelDialog(page)).toHaveCount(1);
    await page.waitForTimeout(100);
    await expect(cancelDialog(page)).toHaveCount(1);
    await expect(goneToast(page)).toHaveCount(0);
    await cancelDialog(page).getByRole("textbox").fill("Se duplicó");
    await cancelDialog(page).getByRole("button", { name: "Cancelar pago" }).click();
    await expect(page.getByText("Pago cancelado correctamente")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
  };
  const detailStaysCancelled = async (page: Page) => {
    await chooseAction(page, 1, "Ver detalle");
    await expect(detailDialog(page)).toContainText("Pago cancelado");
    await page.waitForTimeout(100);
    await expect(dialogs(page)).toHaveCount(1);
    await expect(detailDialog(page)).toContainText("Pago cancelado");
    await expect(detailDialog(page)).toContainText("Se duplicó");
    await expect(goneToast(page)).toHaveCount(0);
  };

  test("cancelar y enseguida ver detalle: abre cancelado y sigue abierto", async ({ page }) => {
    await open(page);
    await cancelFromRow(page);
    await detailStaysCancelled(page);
    expect((await state(page)).cancels).toEqual([[1, "Se duplicó"]]);
  });

  test("ver detalle, cerrar, cancelar y volver a ver detalle", async ({ page }) => {
    await open(page);
    await chooseAction(page, 1, "Ver detalle");
    await expect(detailDialog(page)).toContainText("Aplicado");
    await expect.poll(async () => (await state(page)).details).toEqual([1]);
    await page.keyboard.press("Escape");
    await expect(dialogs(page)).toHaveCount(0);
    await cancelFromRow(page);
    await detailStaysCancelled(page);
    expect((await state(page)).cancels).toEqual([[1, "Se duplicó"]]);
  });

  test("si toda relectura falla tras cancelar, el detalle abre cancelado y no se cierra", async ({ page }) => {
    await open(page, { mode: { afterCancel: "fail" } });
    await cancelFromRow(page);
    await detailStaysCancelled(page);
    expect((await state(page)).cancels).toEqual([[1, "Se duplicó"]]);
  });
});
