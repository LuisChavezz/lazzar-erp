import { expect, type Page } from "@playwright/test";
import { bundleForBrowser } from "./browserBundle";

/**
 * Arnés del listado de pólizas (EC-1006), como el de cobros: monta en Chromium la
 * `PolizaList` REAL con sus hooks, diálogos, formulario y servicios. Solo se
 * sustituyen el cliente HTTP, la navegación de Next, el botón del PDF y el
 * archivo. Lo comparten los specs `poliza-list-*`.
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
  "@/src/api/v1.api": `
    var call = function (method) {
      return function (url, data) { return window.__http(method, url, data); };
    };
    exports.v1_api = {
      get: function (url, config) { return window.__http("get", url, (config && config.params) || {}); },
      post: call("post"), patch: call("patch"), delete: call("delete")
    };
  `,
  "@/src/features/polizas/components/PolizaPdfButton": `
    exports.PolizaPdfButton = function () { return null; };
  `,
  // El paquete no pasa por el React Compiler: sin él, las columnas cambiarían en
  // cada render y remontarían las celdas, con lo que un menú abierto se cerraría.
  // Aquí son estables, como en la app (los filtros de encabezado se prueban en
  // `poliza-list-filters.spec.ts`; aquí solo se anota con qué filas se arman sus
  // opciones, en \`__headerFilters\`).
  "@/src/components/withHeaderFilters": `
    var stable;
    exports.withHeaderFilters = function (columns, rows) {
      window.__headerFilters = { rows: rows.map(function (row) { return row.id; }) };
      return (stable = stable || columns);
    };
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
 * Backend simulado: filtra por fechas y `usuario_creacion`. `__mode[clave]` decide
 * la respuesta de cada petición: la lista (`"all"` sin filtros, su `fecha_inicio`
 * o, solo con responsable, `"u<id>"`), `"detail"`,
 * `"create"`, `"post"` (contabilizar), `"cancel"` y `"delete"`. `hold` la retiene
 * hasta `__release(clave)`, `fail` responde con un 500, `reject`, con un 400,
 * `missing`, con un 404, `cut` aplica el cambio pero se corta sin respuesta y
 * `lost` se corta sin respuesta y sin aplicar nada. Una
 * lista retenida responde con las filas de cuando SALIÓ, como un servidor lento.
 * `afterWrite` es el modo que toman las lecturas de pólizas en cuanto el servidor
 * aplica una escritura. `__hidden[clave]` son los ids que esa lista no trae. La
 * línea base del alta (`?estatus=Borrador&usuario_creacion=`, clave `"baseline"`)
 * se anota aparte, en `__baselines`. El alta pone su propio folio (`POL-…`) e
 * ignora el que llegue, como el backend desde nucleo-erp#1573. Las
 * escrituras responden sin folio de origen, responsable ni cuentas, como el
 * backend; cancelar una `Contabilizada` agrega su contrapóliza.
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

  var linea = function (id, values) {
    return Object.assign({
      id: id, poliza: 1, cuenta_contable: 10, centro_costo: null, cargo: "0.00", abono: "0.00",
      referencia: null, observaciones: null, orden: id, factura: null, factura_proveedor: null,
      pago: null, cobro: null, movimiento_bancario: null,
      cuenta_contable_codigo: "1105", cuenta_contable_nombre: "Clientes"
    }, values);
  };
  var poliza = function (id, values) {
    return Object.assign({
      id: id, empresa: 1, sucursal: 1, centro_costo: null, folio: "DIA-" + id, folio_consecutivo: null,
      tipo: "Diario", fecha: "2026-11-10", concepto: "Asiento " + id, estatus: "Borrador",
      usuario_creacion: 4, usuario_creacion_nombre: "Ana Ruiz", poliza_reversa_de: null,
      origen_tipo: null, origen_id: null, origen_folio: null, activo: true,
      total_cargos: "100.00", total_abonos: "100.00", cuadre_correcto: true,
      motivo_cancelacion: "", fecha_cancelacion: null, cancelado_por: null, cancelado_por_nombre: null,
      // La cuenta 99 no está en el catálogo del alta: en el detalle sale su nombre.
      poliza_detalles: [
        linea(id * 10 + 1, { cargo: "100.00" }),
        linea(id * 10 + 2, {
          abono: "100.00", cuenta_contable: 99, cuenta_contable_codigo: "4199", cuenta_contable_nombre: "Ventas viejas"
        })
      ]
    }, values);
  };
  var rows = [
    poliza(1, {}),
    poliza(2, { fecha: "2026-11-20", estatus: "Contabilizada", folio: "POL-000002" }),
    poliza(3, { estatus: "Cancelada", usuario_creacion: 5, usuario_creacion_nombre: "Beto Sol" })
  ].concat(window.__extra.map(function (values) { return poliza(values.id, values); }));

  window.__exports = [];
  window.__pdfs = [];
  window.__requests = [];
  window.__baselines = [];
  window.__writes = [];
  window.__details = [];
  window.__waiting = {};
  window.__hidden = window.__initialHidden;
  var httpError = function (status, data) {
    return new AxiosError(String(status), "ERR_BAD_REQUEST", undefined, undefined, { status: status, data: data });
  };
  var respond = function (key, answer, rejection) {
    var mode = window.__mode[key];
    var ok = function () { return { data: answer() }; };
    if (mode === "fail") return Promise.reject(httpError(500, {}));
    if (mode === "fail-once") {
      window.__mode[key] = "ok";
      return Promise.reject(httpError(500, {}));
    }
    // Una página de DRF en lugar del arreglo completo.
    if (mode === "paged") return Promise.resolve({ data: { count: 1, next: "?page=2", results: [] } });
    if (mode === "reject") return Promise.reject(httpError(400, rejection));
    if (mode === "missing") return Promise.reject(httpError(404, { detail: "No encontrado." }));
    if (mode === "cut" || mode === "lost") {
      if (mode === "cut") answer();
      return Promise.reject(new AxiosError("Network Error", "ERR_NETWORK"));
    }
    if (mode !== "hold") return Promise.resolve().then(ok);
    return new Promise(function (resolve, reject) {
      (window.__waiting[key] = window.__waiting[key] || []).push(function (status) {
        status ? reject(httpError(status, { detail: "No encontrado." })) : resolve(ok());
      });
    });
  };
  var find = function (id) { return rows.find(function (row) { return row.id === id; }); };
  window.__setValues = function (id, values) {
    rows = rows.map(function (row) { return row.id === id ? Object.assign({}, row, values) : row; });
  };
  // Otra sesión da de alta una póliza (sin pasar por el formulario).
  window.__addRow = function (values) {
    rows = [poliza(values.id, values)].concat(rows);
  };
  window.__removeRow = function (id) {
    rows = rows.filter(function (row) { return row.id !== id; });
  };
  var listPolizas = function (params) {
    if (params.estatus) {
      window.__baselines.push(JSON.stringify(params));
      var drafts = rows.filter(function (row) {
        return row.estatus === params.estatus
          && (!params.usuario_creacion || row.usuario_creacion === params.usuario_creacion);
      });
      return respond("baseline", function () {
        return drafts.map(function (row) { return { id: row.id, estatus: row.estatus }; });
      });
    }
    var key = params.fecha_inicio
      || (params.fecha_fin ? "fechas" : params.usuario_creacion ? "u" + params.usuario_creacion : "all");
    window.__requests.push(JSON.stringify(params));
    var result = rows.filter(function (row) {
      return (!params.fecha_inicio || (row.fecha && row.fecha >= params.fecha_inicio))
        && (!params.fecha_fin || (row.fecha && row.fecha <= params.fecha_fin))
        && (!params.usuario_creacion || row.usuario_creacion === params.usuario_creacion)
        && (window.__hidden[key] || []).indexOf(row.id) === -1;
    });
    return respond(key, function () { return result; }, { fecha_fin: "No puede ser anterior a fecha_inicio." });
  };
  var afterWrite = function () {
    var next = window.__mode.afterWrite;
    if (!next) return;
    ["all", "detail", "fechas", "2026-11-01", "2026-11-15"].forEach(function (key) { window.__mode[key] = next; });
  };
  var writeResponse = function (row, extra) {
    var result = Object.assign({}, row, extra);
    delete result.origen_folio;
    delete result.usuario_creacion_nombre;
    result.poliza_detalles = row.poliza_detalles.map(function (line) {
      var copy = Object.assign({}, line);
      delete copy.cuenta_contable_codigo;
      delete copy.cuenta_contable_nombre;
      return copy;
    });
    return result;
  };
  var total = function (lines, side) {
    return lines.reduce(function (sum, line) { return sum + Number(line[side]); }, 0);
  };
  // Cada alta crea otra póliza (9, 10…): un alta repetida se nota.
  var nextId = 9;
  var createPoliza = function (body) {
    var cargos = total(body.poliza_detalles, "cargo");
    var abonos = total(body.poliza_detalles, "abono");
    var id = nextId++;
    var created = poliza(id, Object.assign({}, body, {
      folio: "POL-" + String(id).padStart(6, "0"), folio_consecutivo: id, usuario_creacion: Number(window.__user.id),
      fecha: "2026-12-01", total_cargos: cargos.toFixed(2), total_abonos: abonos.toFixed(2),
      // Al centavo, como get_cuadre_correcto desde nucleo-erp#1885.
      cuadre_correcto: cargos.toFixed(2) === abonos.toFixed(2),
      poliza_detalles: body.poliza_detalles.map(function (line, i) { return linea(91 + i, line); })
    }));
    rows = [created].concat(rows);
    return writeResponse(created);
  };
  var cancelPoliza = function (id, motivo) {
    var original = find(id);
    var reversal = null;
    if (original.estatus === "Contabilizada") {
      reversal = poliza(50, {
        folio: "POL-000050", estatus: "Contabilizada", fecha: "2026-12-01", poliza_reversa_de: id,
        concepto: "Cancelación de " + original.folio, origen_tipo: original.origen_tipo,
        origen_id: original.origen_id, origen_folio: original.origen_folio
      });
      rows = [reversal].concat(rows);
    }
    window.__setValues(id, {
      estatus: "Cancelada", motivo_cancelacion: motivo, fecha_cancelacion: "2026-12-01T10:00:00-06:00",
      cancelado_por: 4, cancelado_por_nombre: "Ana Ruiz"
    });
    return writeResponse(find(id), { contrapoliza_id: reversal ? reversal.id : null });
  };

  window.__http = function (method, url, data) {
    if (method === "get") {
      if (url.indexOf("/nucleo/mis-sucursales/") === 0) {
        return respond("branches", function () { return [{ id: 1, codigo: "MTZ", nombre: "MATRIZ" }]; });
      }
      if (url === "/finanzas/cuentas-contables/") {
        return respond("accounts", function () {
          return [
            { id: 10, codigo: "1105", nombre: "Clientes", tipo: "Activo", nivel: 3 },
            { id: 11, codigo: "4100", nombre: "Ventas", tipo: "Ingreso", nivel: 3 }
          ];
        });
      }
      if (url === "/finanzas/centros-costo/") return respond("centers", function () { return []; });
      if (url === "/finanzas/polizas/") return listPolizas(data);
    }
    var match = /^\\/finanzas\\/polizas\\/(?:(\\d+)\\/)?(?:(\\w+)\\/)?$/.exec(url);
    if (!match) return Promise.reject(new Error("Petición inesperada: " + method + " " + url));
    var id = Number(match[1]);
    if (method === "get") {
      window.__details.push(id);
      var row = find(id);
      return row
        ? respond("detail", function () { return Object.assign({}, find(id) || row); })
        : Promise.reject(httpError(404, { detail: "No encontrado." }));
    }
    window.__writes.push([method, url, data === undefined ? null : data]);
    var apply = function (change) {
      return function () {
        var result = change();
        afterWrite();
        return result;
      };
    };
    if (method === "delete") {
      return respond("delete", apply(function () { window.__removeRow(id); }),
        ["No se puede eliminar una póliza contabilizada. Cancelela primero."]);
    }
    if (match[2] === "contabilizar") {
      return respond("post", apply(function () {
        window.__setValues(id, { estatus: "Contabilizada" });
        return writeResponse(find(id));
      }), { poliza_detalles: ["La suma de cargos (100.00) debe ser igual a la suma de abonos (90.00)."] });
    }
    if (match[2] === "cancelar") {
      return respond("cancel", apply(function () { return cancelPoliza(id, data.motivo); }),
        { estatus: "El documento ya está cancelado." });
    }
    return respond("create", apply(function () { return createPoliza(data); }), { folio: ["No es válido."] });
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

export type Mode = Record<
  string,
  "ok" | "hold" | "fail" | "fail-once" | "paged" | "reject" | "missing" | "cut" | "lost"
>;

interface HarnessWindow {
  __headerFilters: { rows: number[] };
  __mode: Mode;
  __hidden: Record<string, number[]>;
  __requests: string[];
  __baselines: string[];
  __details: number[];
  __writes: [method: string, url: string, body: unknown][];
  __exports: { name: string; text: string }[];
  __pdfs: { brand: string; title: string; rows: number }[];
  __setValues: (id: number, values: Record<string, unknown>) => void;
  __removeRow: (id: number) => void;
  __addRow: (values: { id: number } & Record<string, unknown>) => void;
  __release: (key: string, status?: number) => void;
  __client: {
    invalidateQueries: (filters: { queryKey: string[] }) => Promise<void>;
    getQueriesData: (filters: {
      queryKey: string[];
    }) => [unknown[], { id: number; estatus: string }[] | undefined][];
  };
}

export interface OpenOptions {
  search?: string;
  mode?: Mode;
  hidden?: Record<string, number[]>;
  /** Pólizas además de las tres de siempre; lo que no traigan es lo de un borrador sin origen. */
  extra?: ({ id: number } & Record<string, unknown>)[];
  /** Sin ellos, la sesión es de un administrador. */
  permissions?: string[];
  /** Sin sucursal elegida en el workspace. */
  withoutBranch?: boolean;
  /** Una sesión sin el id del usuario. */
  withoutUserId?: boolean;
}

const ORIGIN = "http://harness.test";
let script: string | undefined;

export const open = async (
  page: Page,
  {
    search = "",
    mode = {},
    hidden = {},
    extra = [],
    permissions,
    withoutBranch = false,
    withoutUserId = false,
  }: OpenOptions = {},
) => {
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "next-auth/react",
      "react-hot-toast",
      "@radix-ui/themes",
      "@/src/features/polizas/components/PolizaList",
      "axios",
    ],
    { aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" }, stubs: STUBS },
  );
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  // El usuario de la sesión es Ana Ruiz (4): las altas quedan a su nombre.
  const user = {
    id: withoutUserId ? undefined : "4",
    empresa: 1,
    role: permissions ? "user" : "admin",
    permissions: permissions ?? [],
  };
  const workspace = {
    state: { selectedBranch: withoutBranch ? null : { id: 1 }, companyLabel: null },
    version: 0,
  };
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${inline(
    `localStorage.setItem("workspace-storage", ${JSON.stringify(JSON.stringify(workspace))});
     window.__mode = ${JSON.stringify(mode)};
     window.__initialHidden = ${JSON.stringify(hidden)};
     window.__extra = ${JSON.stringify(extra)};
     window.__user = ${JSON.stringify(user)};`,
  )}${inline(script)}${inline(HARNESS)}</body></html>`;
  await page.route(`${ORIGIN}/**`, (route) =>
    route.request().url().includes("/api/auth/")
      ? route.fulfill({ status: 200, contentType: "application/json", body: "{}" })
      : route.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
  // Un fallo al cargar el paquete dejaría la página vacía y sin explicación.
  const loadErrors: string[] = [];
  page.on("pageerror", (error) => loadErrors.push(error.message));
  await page.goto(`${ORIGIN}/finance/polizas${search}`);
  expect(loadErrors).toEqual([]);
};

export const state = (page: Page) =>
  page.evaluate(() => {
    const harness = window as unknown as HarnessWindow;
    return {
      requests: [...harness.__requests].sort(),
      baselines: harness.__baselines,
      writes: harness.__writes,
      details: harness.__details,
      exports: harness.__exports,
      pdfs: harness.__pdfs,
    };
  });

/** Con qué filas (ids) se arman las opciones de los filtros de encabezado. */
export const headerFilterSource = (page: Page) =>
  page.evaluate(() => (window as unknown as HarnessWindow).__headerFilters);

/** Las escrituras que salieron, como "método url". */
export const writes = async (page: Page) =>
  (await state(page)).writes.map(([method, url]) => `${method} ${url}`);

export const countRequests = async (page: Page, params: string) =>
  (await state(page)).requests.filter((request) => request === params).length;

/** Cambia solo las claves dadas. */
export const setMode = (page: Page, mode: Mode) =>
  page.evaluate((next) => {
    Object.assign((window as unknown as HarnessWindow).__mode, next);
  }, mode);

export const hide = (page: Page, hidden: Record<string, number[]>) =>
  page.evaluate((next) => {
    (window as unknown as HarnessWindow).__hidden = next;
  }, hidden);

/** Cambia la póliza en el servidor, como otra sesión. */
export const setValues = (page: Page, id: number, values: Record<string, unknown>) =>
  page.evaluate(
    ([target, next]) =>
      (window as unknown as HarnessWindow).__setValues(
        target as number,
        next as Record<string, unknown>,
      ),
    [id, values] as const,
  );

/** Da de alta una póliza en el servidor, como otra sesión. */
export const addRow = (page: Page, values: { id: number } & Record<string, unknown>) =>
  page.evaluate((next) => (window as unknown as HarnessWindow).__addRow(next), values);

/** Elimina la póliza en el servidor, como otra sesión. */
export const removeRow = (page: Page, id: number) =>
  page.evaluate((target) => (window as unknown as HarnessWindow).__removeRow(target), id);

export const forgetRequests = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as HarnessWindow).__requests = [];
  });

export const release = (page: Page, key: string, status?: number) =>
  page.evaluate(
    ([k, s]) => (window as unknown as HarnessWindow).__release(k as string, s as number | undefined),
    [key, status] as const,
  );

export const invalidate = (page: Page, key: string) =>
  page.evaluate(
    (k) => (window as unknown as HarnessWindow).__client.invalidateQueries({ queryKey: [k] }),
    key,
  );

/** "id:estatus" de cada variante en caché, con sus filtros como clave. */
export const cachedRows = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(
      (window as unknown as HarnessWindow).__client
        .getQueriesData({ queryKey: ["polizas", "list"] })
        .map(([key, data]) => [
          JSON.stringify(key[2]),
          data?.map((row) => `${row.id}:${row.estatus}`),
        ]),
    ),
  );

/** La URL cambia sin tocar la barra (un diálogo modal la cubre), como con Atrás. */
export const changeUrl = (page: Page, search: string) =>
  page.evaluate((next) => history.replaceState(null, "", next), search);

/** La lista sin filtros, como viaja. */
export const ALL = "{}";

export const tableBody = (page: Page) => page.locator("tbody").first();

// `includeHidden`: un diálogo modal oculta la tabla a la accesibilidad.
export const menu = (page: Page, folio: string) =>
  page.getByRole("button", { name: `Ver acciones de ${folio}`, exact: true, includeHidden: true });

export const row = (page: Page, folio: string) =>
  page.locator("tbody tr").filter({ has: menu(page, folio) });

export const dialogs = (page: Page) => page.locator('[role="dialog"], [role="alertdialog"]');

export const chooseAction = async (page: Page, folio: string, action: string) => {
  await menu(page, folio).click();
  await page.getByRole("menuitem", { name: action }).click();
};

export const createDialog = (page: Page) => page.getByRole("dialog", { name: /Nueva Póliza/ });

/** Abre el alta y captura un asiento de 2 movimientos: cargo a Clientes y abono a Ventas. */
export const fillPolizaForm = async (
  page: Page,
  { cargo = "100", abono = "100" }: { cargo?: string; abono?: string } = {},
) => {
  await page.getByRole("button", { name: "+ Nueva póliza" }).click();
  const form = createDialog(page);
  for (const account of ["Clientes", "Ventas"]) {
    // El renglón que ya tiene cuenta deja de decir "Seleccionar cuenta...".
    await form.getByRole("button", { name: /Seleccionar cuenta/ }).first().click();
    const picker = dialogs(page).last();
    await picker.getByRole("button", { name: new RegExp(account) }).click();
    await picker.getByRole("button", { name: "Confirmar selección" }).click();
    await expect(form).toContainText(account);
  }
  await form.getByLabel("Cargo", { exact: true }).first().fill(cargo);
  await form.getByLabel("Abono", { exact: true }).last().fill(abono);
};
