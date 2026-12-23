import { expect, test, type Page } from "@playwright/test";
import { bundleForBrowser } from "./support/browserBundle";
import {
  COBRO_REP_PENDING_CANCELLABLE_MESSAGE,
  COBRO_REP_PENDING_MESSAGE,
} from "@/src/features/collections/utils/cobroRepStamping";

/**
 * EC-1005: las consultas, la exportación, los diálogos y las acciones del
 * listado de cobros. Mismo arnés que `payment-list-queries.spec.ts`: monta en
 * Chromium la `CollectionList` REAL con sus hooks, diálogos, formulario y
 * servicios, más la sección "Cobros" del detalle de CxC. Solo se sustituyen el
 * cliente HTTP, la navegación de Next, el botón del PDF y el archivo.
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
      return function (url, data, config) { return window.__http(method, url, data, config); };
    };
    exports.v1_api = {
      get: function (url, config) { return window.__http("get", url, (config && config.params) || {}); },
      post: call("post"), patch: call("patch"), delete: call("delete")
    };
  `,
  "@/src/features/collections/components/CobroPdfButton": `
    exports.CobroPdfButton = function () { return null; };
  `,
  // El paquete no pasa por el React Compiler: sin él, las columnas cambiarían en
  // cada render y remontarían las celdas, con lo que un menú abierto se cerraría.
  // Aquí son estables, como en la app (los filtros de encabezado se prueban en
  // `collection-list-filters.spec.ts`).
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
 * Backend simulado: filtra por `cliente` y fechas. `__mode[clave]` decide la
 * respuesta de cada petición (`"all"` sin filtros, el id del cliente, `"fechas"`,
 * `"detail"`, `"cxc"`, `"create"`, `"save"`, `"delete"`, `"cancel"`, `"stamp"` o
 * `"cancel-rep"`): `hold` la retiene hasta `__release(clave)`, `fail` responde
 * con error, `reject`, con un 400 por campo, `missing`, con un 404, `forbidden`,
 * con un 403 y `cut` aplica el cambio pero se corta sin respuesta. Una lista retenida responde con las
 * filas de cuando SALIÓ, como un servidor lento; con `old`, también cualquier otra
 * lectura. `cutOnce` es como `cut`, solo para la primera petición. `afterWrite` es el modo que
 * toman todas las lecturas de cobros en cuanto el servidor aplica una escritura.
 * `__hidden[clave]` son los ids que esa lista (o `"cxc"`) no trae. Las escrituras responden
 * sin la factura de cada línea ni `facturas_ppd`. Todo cambio de un cobro, también
 * el de `__setValues` (otra sesión), mueve su `updated_at`.
 *
 * El alta es idempotente como la de nucleo-erp (EC-1031): guarda cada envío
 * (`__submissions`: la `Idempotency-Key` y el cuerpo TAL CUAL llegó) y, con una
 * clave ya usada, responde el cobro que creó en su estado actual sin crear otro.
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
  var List = window.__modules[6].CollectionList;
  var AxiosError = window.__modules[7].AxiosError;
  var CxcSection = window.__modules[8].AccountsReceivableCobrosSection;
  var h = React.createElement;

  var linea = function (id, cxc, folio, importe) {
    return {
      id: id, cobro: 1, cxc: cxc, importe_aplicado: importe, observaciones: null,
      created_at: null, factura_id: cxc + 5000, factura_folio: folio
    };
  };
  var cobro = function (id, cliente, nombre, values) {
    return Object.assign({
      id: id, empresa: 1, cliente: cliente, cliente_nombre: nombre, cuenta_bancaria: 3,
      cuenta_bancaria_alias: "BBVA", cuenta_bancaria_moneda_codigo: "MXN", cuenta_bancaria_activo: true,
      sucursal: 1, sucursal_nombre: "MATRIZ", sucursal_codigo: "MTZ",
      fecha_cobro: "2026-11-10", metodo_pago: "Transferencia", referencia: "SPEI",
      referencia_operacion: "OP-" + id, total_cobrado: "100.00", moneda: 1, tipo_cambio: "1.000000",
      folio: "COB-" + id, estatus: "Aplicado", observaciones: null, activo: true,
      rep_uuid: null, rep_facturama_id: null, rep_fecha_timbrado: null, rep_pendiente: false,
      rep_cancelacion_solicitada: false, rep_cancelacion_motivo: null,
      rep_cancelacion_en_curso_desde: null, rep_cancelado_uuid: null, rep_fecha_cancelacion: null,
      facturas_ppd: true, updated_at: "2026-11-10T10:00:00.000000-06:00",
      motivo_cancelacion: "", fecha_cancelacion: null, cancelado_por: null, cancelado_por_nombre: null,
      cobro_detalles: [linea(id * 10, id * 100, "F-" + id, "100.00")]
    }, values);
  };
  var rows = [
    cobro(1, 7, "ANA", {
      cuenta_bancaria_moneda_codigo: "USD", total_cobrado: "300.00", cuenta_bancaria_alias: "CUENTA DLS",
      // Desordenadas y con una CxC sin folio: la primera es la línea 11.
      cobro_detalles: [linea(13, 103, null, "50.00"), linea(11, 101, "F-A", "150.00"), linea(12, 102, "F-B", "100.00")]
    }),
    cobro(2, 7, "ANA", { fecha_cobro: "2026-11-20", rep_uuid: "UUID-2", rep_facturama_id: "fm-2" }),
    cobro(3, 8, "BETO", { estatus: "Borrador", folio: null })
  ].concat(Array.from({ length: window.__extraRows }, function (_, i) {
    return cobro(100 + i, 8, "BETO", { total_cobrado: String(1000 + i) + ".00" });
  }));
  var cxcs = [[101, "F-A", 7], [102, "F-B", 7], [103, null, 7], [200, "F-2", 7], [300, "F-3", 8], [900, "F-9", 8]]
    .map(function (cxc) {
      return {
        id: cxc[0], factura_folio: cxc[1], cliente: cxc[2], saldo: "500.00",
        // Las del cobro 1, en la moneda de su cuenta.
        moneda_codigo: cxc[0] <= 103 ? "USD" : "MXN",
        moneda_id: cxc[0] <= 103 ? 2 : 1,
        estatus: "Pendiente", fecha_vencimiento: null, cobrable: true
      };
    });

  window.__exports = [];
  window.__pdfs = [];
  window.__requests = [];
  window.__writes = [];
  window.__submissions = [];
  window.__createPlan = [];
  var createdByKey = {};
  window.__details = [];
  window.__cxcReads = 0;
  window.__waiting = {};
  window.__hidden = {};
  var httpError = function (status, data) {
    return new AxiosError(String(status), "ERR_BAD_REQUEST", undefined, undefined, { status: status, data: data });
  };
  var respond = function (key, answer, rejection) {
    var mode = window.__mode[key];
    var ok = function () { return { data: answer() }; };
    if (mode === "fail") return Promise.reject(new Error("500"));
    if (mode === "reject") return Promise.reject(httpError(400, rejection));
    if (mode === "forbidden") return Promise.reject(httpError(403, { detail: "Sin permiso." }));
    if (mode === "missing") return Promise.reject(httpError(404, { detail: "No encontrado." }));
    if (mode === "cut" || mode === "cutOnce") {
      if (mode === "cutOnce") window.__mode[key] = "ok";
      answer();
      return Promise.reject(new AxiosError("Network Error", "ERR_NETWORK"));
    }
    if (mode !== "hold" && mode !== "old") return Promise.resolve().then(ok);
    var old = mode === "old" ? ok() : null;
    return new Promise(function (resolve, reject) {
      (window.__waiting[key] = window.__waiting[key] || []).push(function (status) {
        if (status === "cut") {
          answer();
          return reject(new AxiosError("Network Error", "ERR_NETWORK"));
        }
        status ? reject(httpError(status, { detail: "No encontrado." })) : resolve(old || ok());
      });
    });
  };
  var find = function (id) { return rows.find(function (row) { return row.id === id; }); };
  var versions = 0;
  window.__setValues = function (id, values) {
    var version = { updated_at: "2026-12-23T13:27:17." + String(++versions).padStart(6, "0") + "-06:00" };
    rows = rows.map(function (row) { return row.id === id ? Object.assign({}, row, version, values) : row; });
  };
  var listCobros = function (params) {
    var key = params.cliente
      ? String(params.cliente)
      : params.fecha_inicio || params.fecha_fin ? "fechas" : "all";
    window.__requests.push(JSON.stringify(params));
    var result = rows.filter(function (row) {
      return (!params.cliente || row.cliente === params.cliente)
        && (!params.fecha_inicio || row.fecha_cobro >= params.fecha_inicio)
        && (!params.fecha_fin || row.fecha_cobro <= params.fecha_fin)
        && (window.__hidden[key] || []).indexOf(row.id) === -1;
    });
    return respond(key, function () { return result; }, { fecha_fin: "No puede ser anterior a fecha_inicio." });
  };
  var write = function (key, id, data, apply, rejection) {
    window.__writes.push([key, id, data]);
    return respond(key, function () {
      var result = apply();
      if (window.__mode.afterWrite) {
        ["all", "7", "8", "detail"].forEach(function (read) { window.__mode[read] = window.__mode.afterWrite; });
      }
      if (!result) return result;
      var written = Object.assign({}, result, {
        cobro_detalles: result.cobro_detalles.map(function (line) {
          var copy = Object.assign({}, line);
          delete copy.factura_id;
          delete copy.factura_folio;
          return copy;
        })
      });
      // Como \`CobroSerializer\`: las escrituras no traen \`facturas_ppd\` (EC-1107).
      delete written.facturas_ppd;
      return written;
    }, rejection || { estatus: "El documento ya está cancelado." });
  };
  var update = function (id, values) {
    window.__setValues(id, values);
    return find(id);
  };
  var nextLine = 9000;
  var withLines = function (data) {
    return Object.assign({}, data, {
      cobro_detalles: data.cobro_detalles.map(function (line) {
        var cxc = cxcs.find(function (item) { return item.id === line.cxc; });
        return Object.assign(
          linea(nextLine++, line.cxc, cxc ? cxc.factura_folio : null, line.importe_aplicado),
          { observaciones: line.observaciones }
        );
      })
    });
  };
  var actions = {
    "cancelar": function (id, data) {
      return write("cancel", id, data, function () {
        return update(id, {
          estatus: "Cancelado", motivo_cancelacion: data.motivo,
          fecha_cancelacion: "2026-12-01T10:00:00-06:00", cancelado_por: 4, cancelado_por_nombre: "Ana Ruiz"
        });
      });
    },
    "timbrar-rep": function (id, data) {
      return write("stamp", id, data, function () {
        return update(id, { rep_uuid: "UUID-NUEVO", rep_facturama_id: "fm-nuevo" });
      }, { rep: ["La factura F-A no está timbrada."] });
    },
    "cancelar-rep": function (id, data) {
      return write("cancel-rep", id, data, function () {
        return update(id, {
          rep_uuid: null, rep_facturama_id: null, rep_cancelado_uuid: find(id).rep_uuid,
          rep_fecha_cancelacion: "2026-12-01T10:00:00-06:00"
        });
      });
    }
  };
  window.__http = function (method, url, data, config) {
    var parts = url.split("/").filter(Boolean).slice(1);
    var id = Number(parts[1]);
    if (parts[0] === "cobros") {
      if (parts[2]) return actions[parts[2]](id, data);
      if (method === "get" && !parts[1]) return listCobros(data);
      if (method === "get") {
        window.__details.push(id);
        return respond("detail", function () {
          if (!find(id)) throw httpError(404, { detail: "No encontrado." });
          return Object.assign({}, find(id));
        });
      }
      if (method === "post") {
        var key = config && config.headers && config.headers["Idempotency-Key"];
        window.__submissions.push({ key: key, body: data });
        var body = typeof data === "string" ? JSON.parse(data) : data;
        var plan = window.__createPlan.shift();
        if (plan) {
          window.__writes.push(["create", null, body]);
          return Promise.reject(
            plan === "lost" ? new AxiosError("Network Error", "ERR_NETWORK")
            : plan === "error" ? new Error("fallo del cliente")
            : httpError(plan.status, plan.data)
          );
        }
        return write("create", null, body, function () {
          if (key && createdByKey[key]) return find(createdByKey[key]);
          var created = cobro(9, body.cliente, "BETO", Object.assign(withLines(body), {
            folio: body.estatus === "Aplicado" ? "COB-9" : null
          }));
          rows = [created].concat(rows);
          if (key) createdByKey[key] = created.id;
          return created;
        }, { cliente: ["No es válido."] });
      }
      if (method === "patch") {
        return write("save", id, data, function () {
          return update(id, Object.assign(withLines(data), {
            folio: data.estatus === "Aplicado" ? "COB-" + id : null
          }));
        }, { cobro_detalles: ["Las líneas solo se editan mientras el cobro es Borrador."] });
      }
      return write("delete", id, data, function () {
        rows = rows.filter(function (row) { return row.id !== id; });
      });
    }
    if (parts[0] === "cuentas-por-cobrar") {
      if (parts[1]) return Promise.resolve({ data: cxcs.find(function (cxc) { return cxc.id === id; }) });
      window.__cxcReads += 1;
      return respond("cxc", function () {
        return cxcs.filter(function (cxc) {
          return (!data.cliente || cxc.cliente === data.cliente)
            && (window.__hidden.cxc || []).indexOf(cxc.id) === -1;
        });
      });
    }
    if (parts[0] === "clientes-contabilidad") {
      return Promise.resolve({ data: [
        { id: 7, nombre: "ANA", razon_social: "ANA", activo: true },
        { id: 8, nombre: "BETO", razon_social: "BETO", activo: true }
      ] });
    }
    if (parts[0] === "cuentas-bancarias") {
      return Promise.resolve({ data: [
        { id: 3, alias: "BBVA", banco_nombre: "BBVA", moneda: 1, moneda_codigo: "MXN", activo: true }
      ] });
    }
    return Promise.reject(new Error("sin simular: " + method + " " + url));
  };
  /**
   * Responde a las peticiones retenidas de esa clave; con status, con ese error, y
   * con "cut" aplica el cambio pero se corta sin respuesta.
   */
  window.__release = function (key, status) {
    window.__mode[key] = "ok";
    (window.__waiting[key] || []).splice(0).forEach(function (answer) { answer(status); });
  };
  var session = { expires: "2099-01-01T00:00:00.000Z", user: window.__user };
  // Cobros es una ruta: \`__showList(false)\` la desmonta, como Atrás, con la misma caché.
  var ListRoute = function () {
    var shown = React.useState(true);
    window.__showList = shown[1];
    return shown[0] ? h(List) : h("p", null, "Otra pantalla");
  };
  var root;
  var mount = function () {
    window.__client = new Query.QueryClient({
      defaultOptions: { queries: { staleTime: 900000, retryDelay: 1, refetchOnWindowFocus: false } }
    });
    root = ReactDOMClient.createRoot(document.getElementById("root"));
    root.render(
      h(Theme, null,
        h(SessionProvider, { session: session, refetchOnWindowFocus: false },
          h(Query.QueryClientProvider, { client: window.__client },
            h(ListRoute),
            window.__cxcId ? h("section", { "data-testid": "cxc" }, h(CxcSection, { cuentaId: window.__cxcId })) : null,
            h(Toaster)))));
  };
  // Recargar la página: otro \`QueryClient\`, con el mismo servidor.
  window.__reload = function () {
    root.unmount();
    mount();
  };
  mount();
`;

type Mode = Record<string, "ok" | "hold" | "old" | "fail" | "reject" | "missing" | "forbidden" | "cut" | "cutOnce">;
interface HarnessWindow {
  __mode: Mode;
  __hidden: Record<string, number[]>;
  __requests: string[];
  __details: number[];
  __writes: [string, number | null, Record<string, unknown> | undefined][];
  __submissions: { key: string | undefined; body: unknown }[];
  __createPlan: unknown[];
  __cxcReads: number;
  __exports: { name: string; text: string }[];
  __pdfs: { brand: string; title: string; rows: number }[];
  __setValues: (id: number, values: Record<string, unknown>) => void;
  __release: (key: string, status?: number | "cut") => void;
  __showList: (shown: boolean) => void;
  __reload: () => void;
  __client: {
    invalidateQueries: (filters: { queryKey: string[] }) => Promise<void>;
    getQueriesData: (filters: { queryKey: string[] }) => [unknown[], { id: number }[] | undefined][];
  };
}

interface OpenOptions {
  search?: string;
  mode?: Mode;
  /** Sin ellos, la sesión es de un administrador. */
  permissions?: string[];
  extraRows?: number;
  /** Monta también la sección "Cobros" del detalle de esta CxC. */
  cxcId?: number;
}

const ORIGIN = "http://harness.test";
let script: string | undefined;

const open = async (
  page: Page,
  { search = "", mode = {}, permissions, extraRows = 0, cxcId }: OpenOptions = {},
) => {
  script ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "next-auth/react",
      "react-hot-toast",
      "@radix-ui/themes",
      "@/src/features/collections/components/CollectionList",
      "axios",
      "@/src/features/accounts-receivable/components/AccountsReceivableCobrosSection",
    ],
    { aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" }, stubs: STUBS },
  );
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const user = { id: "1", role: permissions ? "user" : "admin", permissions: permissions ?? [] };
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${inline(
    `window.__mode = ${JSON.stringify(mode)};
     window.__user = ${JSON.stringify(user)};
     window.__extraRows = ${extraRows};
     window.__cxcId = ${cxcId ?? 0};`,
  )}${inline(script)}${inline(HARNESS)}</body></html>`;
  await page.route(`${ORIGIN}/**`, (route) =>
    route.request().url().includes("/api/auth/")
      ? route.fulfill({ status: 200, contentType: "application/json", body: "{}" })
      : route.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
  // Un fallo al cargar el paquete dejaría la página vacía y sin explicación.
  const loadErrors: string[] = [];
  page.on("pageerror", (error) => loadErrors.push(error.message));
  await page.goto(`${ORIGIN}/finance/collections${search}`);
  expect(loadErrors).toEqual([]);
};

const state = (page: Page) =>
  page.evaluate(() => {
    const harness = window as unknown as HarnessWindow;
    return {
      requests: [...harness.__requests].sort(),
      exports: harness.__exports,
      pdfs: harness.__pdfs,
      writes: harness.__writes,
      cxcReads: harness.__cxcReads,
      details: harness.__details,
    };
  });
const countRequests = async (page: Page, params: string) =>
  (await state(page)).requests.filter((request) => request === params).length;
const writesOf = async (page: Page, key: string) =>
  (await state(page)).writes.filter(([name]) => name === key);
const setMode = (page: Page, mode: Mode) =>
  page.evaluate((next) => {
    (window as unknown as HarnessWindow).__mode = next;
  }, mode);
const hide = (page: Page, hidden: Record<string, number[]>) =>
  page.evaluate((next) => {
    (window as unknown as HarnessWindow).__hidden = next;
  }, hidden);
/** Cambia el cobro en el servidor, como otra sesión. */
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
const release = (page: Page, key: string, status?: number | "cut") =>
  page.evaluate(
    ([k, s]) =>
      (window as unknown as HarnessWindow).__release(k as string, s as number | "cut" | undefined),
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
        .getQueriesData({ queryKey: ["cobros", "list"] })
        .map(([key, data]) => [JSON.stringify(key[2]), data?.map((row) => row.id)]),
    ),
  );
/** La URL cambia sin tocar la barra (un diálogo modal la cubre), como con Atrás. */
const changeUrl = (page: Page, search: string) =>
  page.evaluate((next) => history.replaceState(null, "", next), search);

const ALL = "{}";
const C7 = '{"cliente":7}';
const C8 = '{"cliente":8}';

const tableBody = (page: Page) => page.locator("tbody").first();
/** Cómo se llama cada cobro: el 3 es un borrador, sin folio. */
const label = (id: number) => (id === 3 ? "#3" : `COB-${id}`);
// `includeHidden`: un diálogo modal oculta la tabla a la accesibilidad.
const menu = (page: Page, id: number) =>
  page.getByRole("button", { name: `Ver acciones de ${label(id)}`, exact: true, includeHidden: true });
const row = (page: Page, id: number) => page.locator("tbody tr").filter({ has: menu(page, id) });
const search = (page: Page) => page.getByPlaceholder(/^Buscar cobro/);
const refreshButton = (page: Page) => page.getByRole("button", { name: "Actualizar datos" });
const csv = (page: Page) => page.getByRole("button", { name: "Exportar cobros a Excel" });
const pdf = (page: Page) => page.getByRole("button", { name: "Exportar cobros a PDF" });
const cliente = (page: Page) => page.getByLabel("Cliente", { exact: true });
const optionsError = (page: Page) =>
  page.getByRole("alert").filter({ hasText: "No se pudieron cargar las opciones" });
const dialogs = (page: Page) => page.locator('[role="dialog"], [role="alertdialog"]');
const detail = (page: Page) =>
  page.locator('[role="dialog"]').filter({ hasText: "Detalle del Cobro" });
/** El diálogo de arriba: la acción, sobre el detalle. */
const top = (page: Page) => dialogs(page).last();
const chooseAction = async (page: Page, id: number, action: string) => {
  await menu(page, id).click();
  await page.getByRole("menuitem", { name: action }).click();
};
const openDetail = async (page: Page, id: number) => {
  await chooseAction(page, id, "Ver detalle");
  await expect(detail(page)).toContainText(label(id));
};
/** Abre una acción desde el detalle, ya con su lectura fresca. */
const openAction = async (page: Page, id: number, action: string) => {
  await openDetail(page, id);
  await expect.poll(async () => (await state(page)).details.length).toBeGreaterThan(0);
  await detail(page).getByRole("button", { name: action, exact: true }).click();
  await expect(dialogs(page)).toHaveCount(2);
};
const gone = (page: Page, id: number) =>
  page.getByText(`El cobro ${label(id)} ya no existe o no tienes acceso a él.`);

test.describe("consultas del listado de cobros", () => {
  test("sin filtros, la lista, las opciones y la sección de la CxC comparten una petición", async ({ page }) => {
    await open(page, { cxcId: 200 });
    await expect(menu(page, 3)).toBeVisible();
    await expect(cliente(page).locator("option")).toHaveText(["Todos los clientes", "ANA", "BETO"]);
    await expect(page.getByTestId("cxc")).toContainText("COB-2");
    expect((await state(page)).requests).toEqual([ALL]);
  });

  test("con un cliente sale una segunda petición, y las opciones no se reducen", async ({ page }) => {
    await open(page);
    await expect(menu(page, 3)).toBeVisible();
    await cliente(page).selectOption("8");
    await expect(menu(page, 1)).toHaveCount(0);
    expect(new URL(page.url()).search).toBe("?cliente=8");
    await expect(cliente(page).locator("option")).toHaveText(["Todos los clientes", "ANA", "BETO"]);
    expect((await state(page)).requests).toEqual([C8, ALL].sort());

    await page.getByRole("button", { name: "Limpiar filtros" }).click();
    await expect(menu(page, 1)).toBeVisible();
    expect(new URL(page.url()).search).toBe("");
    expect((await state(page)).requests).toEqual([C8, ALL].sort());
  });

  test("las fechas viajan con los nombres del backend; lo que no filtra, no viaja", async ({ page }) => {
    await open(page, {
      search: "?fecha_inicio=2026-11-20&fecha_fin=2026-11-20&cliente=abc&sucursal=1&moneda=1&search=x",
    });
    await expect(menu(page, 2)).toBeVisible();
    await expect(menu(page, 1)).toHaveCount(0);
    expect((await state(page)).requests).toEqual(
      [ALL, '{"fecha_inicio":"2026-11-20","fecha_fin":"2026-11-20"}'].sort(),
    );
    await expect(page.getByLabel("Cobrados desde")).toHaveValue("2026-11-20");
    await expect(cliente(page)).toHaveValue("");
  });

  test("con cambios rápidos queda el último filtro, aunque el anterior responda después", async ({ page }) => {
    await open(page);
    await expect(menu(page, 3)).toBeVisible();
    await setMode(page, { "7": "hold", "8": "hold" });
    await cliente(page).selectOption("7");
    await cliente(page).selectOption("8");
    await expect(csv(page)).toBeDisabled();
    await expect(pdf(page)).toBeDisabled();

    await release(page, "8");
    await expect(menu(page, 1)).toHaveCount(0);
    await release(page, "7");
    await expect.poll(() => cachedIds(page)).toEqual({ [ALL]: [1, 2, 3], [C7]: [1, 2], [C8]: [3] });
    await expect(menu(page, 1)).toHaveCount(0);
  });

  test("un 400 muestra el motivo del campo y no se reintenta", async ({ page }) => {
    await open(page, { search: "?cliente=8", mode: { "8": "reject" } });
    await expect(page.getByText("No puede ser anterior a fecha_inicio.")).toBeVisible();
    expect((await state(page)).requests).toEqual([C8, ALL].sort());
  });

  test("si fallan las dos, Reintentar recupera las dos; si solo falla el filtro, solo esa", async ({ page }) => {
    await open(page, { search: "?cliente=8", mode: { all: "fail", "8": "fail" } });
    await expect(page.getByText("Error al cargar los cobros")).toBeVisible();
    await expect(optionsError(page)).toHaveCount(1);
    await setMode(page, {});
    await forgetRequests(page);
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(menu(page, 3)).toBeVisible();
    await expect(optionsError(page)).toHaveCount(0);
    expect((await state(page)).requests).toEqual([C8, ALL].sort());

    await setMode(page, { "7": "fail" });
    await cliente(page).selectOption("7");
    await expect(page.getByText("Error al cargar los cobros")).toBeVisible();
    await setMode(page, {});
    await forgetRequests(page);
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect(menu(page, 1)).toBeVisible();
    expect((await state(page)).requests).toEqual([C7]);
  });

  test("Actualizar datos relee las dos y muestra progreso hasta que terminan", async ({ page }) => {
    await open(page, { search: "?cliente=7" });
    await expect(menu(page, 1)).toBeVisible();
    await expect(refreshButton(page)).toBeEnabled();
    await setMode(page, { all: "hold" });
    await forgetRequests(page);
    await refreshButton(page).click();
    await expect.poll(async () => (await state(page)).requests).toEqual([C7, ALL].sort());
    await page.waitForTimeout(300);
    await expect(refreshButton(page)).toBeDisabled();
    await release(page, "all");
    await expect(refreshButton(page)).toBeEnabled();
  });
});

test.describe("filas y exportación", () => {
  test("la fila muestra la primera factura con su enlace, «+N», el REP y la moneda", async ({ page }) => {
    await open(page);
    await expect(row(page, 1)).toContainText("F-A+2");
    await expect(row(page, 1).getByTitle("F-B, CxC #103")).toBeVisible();
    await expect(row(page, 1).getByRole("link", { name: "F-A" })).toHaveAttribute(
      "href",
      "/finance/invoicing/5101?from=collections",
    );
    await expect(row(page, 1)).toContainText(/USD\s300\.00/);
    await expect(row(page, 1)).toContainText("Sin REP");
    await expect(row(page, 2)).toContainText("Timbrado");
  });

  test("sin acceso a Facturación, el folio es texto", async ({ page }) => {
    await open(page, { permissions: ["R-CONTABILIDAD-CXC"] });
    await expect(row(page, 1)).toContainText("F-A+2");
    await expect(row(page, 1).getByRole("link")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "+ Nuevo cobro" })).toHaveCount(0);
    await menu(page, 1).click();
    await expect(page.getByRole("menuitem")).toHaveText(["Ver detalle"]);
  });

  test("la búsqueda encuentra lo que está oculto", async ({ page }) => {
    await open(page);
    await expect(menu(page, 3)).toBeVisible();
    const found = [
      ["F-B", 1],
      ["CxC #103", 1],
      ["OP-2", 2],
      ["USD", 1],
      ["Borrador", 3],
      ["Timbrado", 2],
      ["#2", 2],
    ] as const;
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
    expect(name).toMatch(/^cobros.*\.csv$/);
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
      .toEqual([{ brand: "ERP LAZZAR · Finanzas", title: "Cobros", rows: 31 }]);
  });

  test("con la URL ya en otro filtro, el clic se rechaza en lugar de exportar lo anterior", async ({ page }) => {
    await open(page);
    await expect(menu(page, 3)).toBeVisible();
    // El `replaceState` del prototipo no avisa: la URL cambió y el render aún no.
    await page.evaluate(() => History.prototype.replaceState.call(history, null, "", "?cliente=8"));
    await csv(page).click();
    await expect(page.getByText("Los cobros aún se están actualizando")).toBeVisible();
    expect((await state(page)).exports).toEqual([]);
  });
});

test("abrir y cerrar el detalle desde la página 2 no regresa a la 1", async ({ page }) => {
  await open(page, { extraRows: 30 });
  await expect(menu(page, 1)).toBeVisible();
  await page.getByRole("button", { name: /siguiente/i }).click();
  await expect(menu(page, 125)).toBeVisible();
  await openDetail(page, 125);
  await expect.poll(async () => (await state(page)).details).toEqual([125]);
  await page.waitForTimeout(300);
  await expect(menu(page, 125)).toHaveCount(1);
  await expect(menu(page, 1)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialogs(page)).toHaveCount(0);
  await page.waitForTimeout(300);
  await expect(menu(page, 125)).toBeVisible();
});

test.describe("mientras carga otro filtro", () => {
  test("solo se bloquean las filas: la barra y el alta siguen disponibles", async ({ page }) => {
    await open(page);
    await expect(menu(page, 1)).toBeVisible();
    await setMode(page, { "8": "hold" });
    await cliente(page).selectOption("8");
    await expect(tableBody(page)).toHaveAttribute("inert");
    await expect(refreshButton(page)).toBeEnabled();
    await expect(page.getByRole("button", { name: "+ Nuevo cobro" })).toBeEnabled();
    await release(page, "8");
    await expect(tableBody(page)).not.toHaveAttribute("inert");
    await openDetail(page, 3);
  });

  for (const action of ["Ver detalle", "Timbrar REP"]) {
    test(`un menú ya abierto tampoco deja «${action}»`, async ({ page }) => {
      await open(page);
      await menu(page, 1).click();
      await setMode(page, { "8": "hold" });
      await changeUrl(page, "?cliente=8");
      await expect(tableBody(page)).toHaveAttribute("inert");
      await page.getByRole("menuitem", { name: action }).click();
      await expect(page.getByText("Espera a que termine de cargar el filtro.")).toBeVisible();
      await expect(dialogs(page)).toHaveCount(0);
      expect((await state(page)).details).toEqual([]);
    });
  }
});

test.describe("diálogos", () => {
  test("el detalle abre con la fila, muestra lo que traiga su lectura y se relee en cada apertura", async ({ page }) => {
    await open(page, { mode: { detail: "hold" } });
    await expect(menu(page, 1)).toBeVisible();
    // Cambió en otra sesión: la lista de esta no lo sabe. La moneda es un dato
    // DERIVADO: debe salir de la lectura, no de la fila.
    await setValues(page, 1, {
      estatus: "Cancelado",
      motivo_cancelacion: "Desde otra sesión",
      cuenta_bancaria_moneda_codigo: "EUR",
    });
    await openDetail(page, 1);
    await expect(detail(page)).toContainText("Aplicado");
    await expect(detail(page)).toContainText(/Moneda\s*USD/);
    await release(page, "detail");
    await expect(detail(page)).toContainText("Desde otra sesión");
    await expect(detail(page)).toContainText(/Moneda\s*EUR/);
    await expect(row(page, 1)).toContainText("Aplicado");

    await page.keyboard.press("Escape");
    await expect(dialogs(page)).toHaveCount(0);
    await openDetail(page, 1);
    await expect.poll(async () => (await state(page)).details).toEqual([1, 1]);
  });

  test("el detalle usa el folio de cada línea, en el orden de la tabla", async ({ page }) => {
    await open(page);
    await openDetail(page, 1);
    await expect(detail(page).locator("tbody tr")).toHaveText([/^F-A/, /^F-B/, /^CxC #103/]);
  });

  test("siguen abiertos aunque ninguna lista traiga el cobro, o el filtro nuevo falle", async ({ page }) => {
    await open(page, { search: "?cliente=7" });
    await openDetail(page, 1);
    await hide(page, { all: [1] });
    await invalidate(page, "cobros");
    await changeUrl(page, "?cliente=8");
    await expect(menu(page, 3)).toHaveCount(1);
    await expect(detail(page)).toContainText("COB-1");
    await setMode(page, { fechas: "fail" });
    await changeUrl(page, "?fecha_inicio=2026-01-01");
    await expect(page.getByText("Error al cargar los cobros")).toBeAttached();
    await expect(detail(page)).toContainText("COB-1");
  });

  test("siguen abiertos si la lectura falla por otra causa que un 404", async ({ page }) => {
    await open(page, { mode: { detail: "fail" } });
    await openDetail(page, 1);
    await invalidate(page, "cobro-detail");
    await expect(detail(page)).toHaveCount(1);
  });

  for (const action of ["Ver detalle", "Timbrar REP"]) {
    test(`«${action}»: con un 404 se cierra, dice por qué y quita la fila; después se puede reabrir`, async ({ page }) => {
      await open(page);
      await chooseAction(page, 1, action);
      await expect(dialogs(page)).toHaveCount(1);
      await expect.poll(async () => (await state(page)).details).toEqual([1]);
      await setMode(page, { detail: "missing" });
      await hide(page, { all: [1] });
      await invalidate(page, "cobro-detail");
      await expect(dialogs(page)).toHaveCount(0);
      await expect(gone(page, 1)).toBeVisible();
      await expect(menu(page, 1)).toHaveCount(0);

      await setMode(page, {});
      await hide(page, {});
      await invalidate(page, "cobros");
      await chooseAction(page, 1, action);
      await invalidate(page, "cobro-detail");
      await expect(dialogs(page)).toHaveCount(1);
    });
  }

  test("un 404 cierra también la acción abierta sobre el detalle", async ({ page }) => {
    await open(page);
    await openAction(page, 1, "Cancelar cobro");
    await setMode(page, { detail: "missing" });
    await invalidate(page, "cobro-detail");
    await expect(dialogs(page)).toHaveCount(0);
    await expect(gone(page, 1)).toBeVisible();
  });
});

test.describe("acciones", () => {
  /** En la lista filtrada y en la completa. */
  const expectInBothLists = async (page: Page, id: number, texts: (string | RegExp)[]) => {
    for (const clear of [false, true]) {
      if (clear) {
        await page.getByRole("button", { name: "Limpiar filtros" }).click();
        await expect(menu(page, 3)).toBeVisible();
      }
      for (const text of texts) await expect(row(page, id)).toContainText(text);
    }
  };

  test("cancelar: aunque falle toda relectura, quedan el estatus, la factura y la moneda", async ({ page }) => {
    await open(page, { search: "?cliente=7", mode: { afterWrite: "fail" } });
    await openAction(page, 1, "Cancelar cobro");
    await top(page).getByRole("textbox").fill("Se duplicó");
    await top(page).getByRole("button", { name: "Cancelar cobro" }).click();
    await expect(page.getByText("Cobro COB-1 cancelado")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(1);
    await expect(detail(page)).toContainText("Se duplicó");
    await expect(detail(page).locator("tbody tr").first()).toContainText("F-A");
    await page.keyboard.press("Escape");
    await expectInBothLists(page, 1, ["Cancelado", "F-A+2", /USD\s300\.00/]);
    expect((await writesOf(page, "cancel")).map(([, id, data]) => [id, data])).toEqual([
      [1, { motivo: "Se duplicó" }],
    ]);
  });

  for (const failure of ["forbidden", "fail"] as const) {
    test(`una cancelación fallida (${failure}) no da por vigente un filtro invalidado`, async ({ page }) => {
      await open(page, { search: "?cliente=7" });
      await expect(menu(page, 1)).toBeVisible();
      await page.getByRole("button", { name: "Limpiar filtros" }).click();
      await expect(menu(page, 3)).toBeVisible();
      // Otra acción invalidó las listas: la filtrada, fuera de pantalla, no se relee.
      await invalidate(page, "cobros");
      await setValues(page, 2, { total_cobrado: "777.00" });
      await setMode(page, { cancel: failure });
      await openAction(page, 1, "Cancelar cobro");
      await top(page).getByRole("textbox").fill("Se duplicó");
      await top(page).getByRole("button", { name: "Cancelar cobro" }).click();
      await expect.poll(async () => (await writesOf(page, "cancel")).length).toBe(1);
      await forgetRequests(page);
      await changeUrl(page, "?cliente=7");
      await expect.poll(() => countRequests(page, C7)).toBe(1);
      await expect(row(page, 2)).toContainText("$777.00");
    });
  }

  test("timbrar el REP desde la fila: igual, y sin abrir el detalle", async ({ page }) => {
    await open(page, { search: "?cliente=7", mode: { afterWrite: "fail" } });
    await chooseAction(page, 1, "Timbrar REP");
    await top(page).getByRole("button", { name: "Timbrar REP" }).click();
    await expect(page.getByText("REP del cobro COB-1 timbrado. UUID UUID-NUEVO")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
    await expectInBothLists(page, 1, ["Timbrado", "F-A+2"]);
  });

  test("un cobro de facturas no PPD no ofrece «Timbrar REP» y su REP «No aplica»", async ({ page }) => {
    await open(page, { search: "?cliente=7" });
    await expect(row(page, 1)).toContainText("Sin REP");
    await setValues(page, 1, { facturas_ppd: false });
    await invalidate(page, "cobros");
    await expect(row(page, 1)).toContainText("No aplica");
    await menu(page, 1).click();
    await expect(page.getByRole("menuitem")).toHaveText(["Ver detalle"]);
    await page.getByRole("menuitem", { name: "Ver detalle" }).click();
    await expect(detail(page)).toContainText("No aplica");
    await expect(detail(page).getByRole("button", { name: "Timbrar REP" })).toHaveCount(0);
    expect(await writesOf(page, "stamp")).toEqual([]);
  });

  test("timbrar: si la lectura previa ya no es de facturas PPD, no hay POST", async ({ page }) => {
    await open(page, { search: "?cliente=7" });
    await chooseAction(page, 1, "Timbrar REP");
    await setValues(page, 1, { facturas_ppd: false });
    await top(page).getByRole("button", { name: "Timbrar REP" }).click();
    await expect(page.getByText("El REP del cobro COB-1 no aplica: no todas sus facturas son PPD.")).toBeVisible();
    expect(await writesOf(page, "stamp")).toEqual([]);
    // La relectura de las listas trae el estado nuevo.
    await expect(row(page, 1)).toContainText("No aplica");
  });

  test("timbrar: aunque falle la relectura, la lectura previa no PPD deja la fila sin la acción", async ({ page }) => {
    await open(page, { search: "?cliente=7" });
    await chooseAction(page, 1, "Timbrar REP");
    await setValues(page, 1, { facturas_ppd: false });
    await setMode(page, { "7": "fail", all: "fail" });
    await top(page).getByRole("button", { name: "Timbrar REP" }).click();
    await expect(page.getByText("El REP del cobro COB-1 no aplica: no todas sus facturas son PPD.")).toBeVisible();
    // La relectura de las listas falla (con su reintento): la fila sale de la lectura previa.
    await expect.poll(() => countRequests(page, C7)).toBeGreaterThanOrEqual(2);
    await expect(row(page, 1)).toContainText("No aplica");
    await menu(page, 1).click();
    await expect(page.getByRole("menuitem")).toHaveText(["Ver detalle"]);
    expect(await writesOf(page, "stamp")).toEqual([]);
  });

  test("timbrar: si la lectura previa ya trae REP, avisa con su UUID y no hay POST", async ({ page }) => {
    await open(page, { search: "?cliente=7" });
    await chooseAction(page, 1, "Timbrar REP");
    await setValues(page, 1, { rep_uuid: "UUID-OTRA", facturas_ppd: false });
    await top(page).getByRole("button", { name: "Timbrar REP" }).click();
    await expect(page.getByText("El cobro COB-1 ya tenía REP (UUID UUID-OTRA).")).toBeVisible();
    expect(await writesOf(page, "stamp")).toEqual([]);
  });

  // EC-1126: timbrado sin confirmar, con y sin id de Facturama.
  test("timbrar: si la lectura previa trae un timbrado pendiente con id, remite a «Cancelar REP»", async ({ page }) => {
    await open(page, { search: "?cliente=7" });
    await chooseAction(page, 1, "Timbrar REP");
    await setValues(page, 1, { rep_pendiente: true, rep_facturama_id: "fm-1" });
    await top(page).getByRole("button", { name: "Timbrar REP" }).click();
    await expect(page.getByText(COBRO_REP_PENDING_CANCELLABLE_MESSAGE)).toBeVisible();
    expect(await writesOf(page, "stamp")).toEqual([]);
  });

  test("timbrar: si la lectura previa trae un timbrado pendiente sin id, remite a soporte", async ({ page }) => {
    await open(page, { search: "?cliente=7" });
    await chooseAction(page, 1, "Timbrar REP");
    await setValues(page, 1, { rep_pendiente: true });
    await top(page).getByRole("button", { name: "Timbrar REP" }).click();
    await expect(page.getByText(COBRO_REP_PENDING_MESSAGE)).toBeVisible();
    expect(await writesOf(page, "stamp")).toEqual([]);
  });

  const pendingVariants = [
    {
      name: "pendiente con id de Facturama: la nota remite a «Cancelar REP»",
      values: { rep_pendiente: true, rep_facturama_id: "fm-1" },
      state: "Timbrado pendiente",
      note: COBRO_REP_PENDING_CANCELLABLE_MESSAGE,
      cancelRep: 1,
    },
    {
      name: "con la cancelación solicitada: sin nota de pendiente",
      values: { rep_pendiente: true, rep_facturama_id: "fm-1", rep_cancelacion_solicitada: true },
      state: "Cancelación solicitada",
      note: null,
      cancelRep: 1,
    },
    {
      name: "pendiente sin id de Facturama: la nota remite a soporte",
      values: { rep_pendiente: true },
      state: "Timbrado pendiente",
      note: COBRO_REP_PENDING_MESSAGE,
      cancelRep: 0,
    },
  ];
  for (const { name, values, state: repState, note, cancelRep } of pendingVariants) {
    test(`detalle con REP sin UUID, ${name}`, async ({ page }) => {
      await open(page, { search: "?cliente=7" });
      await setValues(page, 1, values);
      await invalidate(page, "cobros");
      await expect(row(page, 1)).toContainText(repState);
      await openDetail(page, 1);
      await expect(detail(page)).toContainText(repState);
      for (const message of [COBRO_REP_PENDING_CANCELLABLE_MESSAGE, COBRO_REP_PENDING_MESSAGE]) {
        await expect(detail(page).getByText(message, { exact: true })).toHaveCount(message === note ? 1 : 0);
      }
      await expect(detail(page).getByRole("button", { name: "Cancelar REP", exact: true })).toHaveCount(cancelRep);
    });
  }

  test("cancelar el REP: el detalle y las listas pasan a «Cancelado ante el SAT»", async ({ page }) => {
    await open(page, { search: "?cliente=7", mode: { afterWrite: "fail" } });
    await openAction(page, 2, "Cancelar REP");
    await top(page).locator("select").selectOption("02");
    await top(page).getByRole("textbox").fill("Se timbró de más");
    await top(page).getByRole("button", { name: "Cancelar REP" }).click();
    await expect(page.getByText("REP del cobro COB-2 cancelado ante el SAT")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(1);
    await expect(detail(page)).toContainText("Cancelado ante el SAT");
    await expect(detail(page)).toContainText("UUID-2");
    await page.keyboard.press("Escape");
    await expectInBothLists(page, 2, ["Cancelado ante el SAT", "F-2"]);
  });

  test("aplicar un borrador: aunque falle la relectura, quedan estatus, folio y factura", async ({ page }) => {
    await open(page, { search: "?cliente=8", mode: { afterWrite: "fail" } });
    await openAction(page, 3, "Aplicar");
    await top(page).getByRole("button", { name: "Aplicar cobro" }).click();
    await expect(page.getByText("Cobro COB-3 aplicado")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(1);
    await expect(detail(page).getByRole("button", { name: "Editar" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    const applied = page
      .locator("tbody tr")
      .filter({ has: page.getByRole("button", { name: "Ver acciones de COB-3" }) });
    await expect(applied).toContainText("Aplicado");
    await expect(applied).toContainText("F-3");
  });

  test("aplicar: si el borrador cambió, no lo aplica; muestra lo actual y pide confirmar de nuevo", async ({ page }) => {
    const linea = (id: number, cxc: number, folio: string, importe: string) => ({
      id, cobro: 3, cxc, importe_aplicado: importe, observaciones: null,
      created_at: "", factura_id: cxc + 5000, factura_folio: folio,
    });
    await open(page, { search: "?cliente=8" });
    await openAction(page, 3, "Aplicar");
    const confirm = top(page).getByRole("button", { name: "Aplicar cobro" });
    await expect(top(page)).toContainText("$100.00");

    // Otra sesión cambia el total, la cuenta y las líneas.
    await setValues(page, 3, {
      total_cobrado: "450.00", cuenta_bancaria: 4, cuenta_bancaria_alias: "OTRA CUENTA",
      cobro_detalles: [linea(32, 900, "F-9", "350.00"), linea(31, 300, "F-3", "100.00")],
    });
    await confirm.click();
    await expect(top(page)).toContainText("El borrador cambió desde que abriste esta confirmación");
    await expect(top(page)).toContainText("$450.00");
    await expect(top(page)).toContainText("2 cuentas por cobrar");
    await expect(top(page)).toContainText("OTRA CUENTA");
    await expect(top(page).locator("li")).toHaveText([/^F-3.*100\.00/, /^F-9.*350\.00/]);
    expect(await writesOf(page, "save")).toEqual([]);
    // El detalle que queda debajo también se pone al día.
    await expect(detail(page)).toContainText("OTRA CUENTA");

    // Cambia otra vez: la segunda confirmación se compara con lo que muestra.
    await setValues(page, 3, { total_cobrado: "350.00", cobro_detalles: [linea(33, 900, "F-9", "350.00")] });
    await confirm.click();
    await expect(top(page)).toContainText("1 cuenta por cobrar");
    expect(await writesOf(page, "save")).toEqual([]);

    await confirm.click();
    await expect(page.getByText("Cobro COB-3 aplicado")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(1);
    const saved = await writesOf(page, "save");
    expect(saved).toHaveLength(1);
    expect(saved[0][2]).toMatchObject({ total_cobrado: "350.00", cuenta_bancaria: 4, estatus: "Aplicado" });
  });

  test("aplicar: otra apertura no conserva el aviso de la anterior", async ({ page }) => {
    await open(page);
    await openAction(page, 3, "Aplicar");
    await setValues(page, 3, { total_cobrado: "90.00" });
    await top(page).getByRole("button", { name: "Aplicar cobro" }).click();
    await expect(top(page)).toContainText("El borrador cambió");
    await top(page).getByRole("button", { name: "Volver" }).click();
    await expect(dialogs(page)).toHaveCount(1);
    await expect(detail(page)).toContainText("$90.00");
    await detail(page).getByRole("button", { name: "Aplicar", exact: true }).click();
    await expect(top(page)).toContainText("se aplicará por $90.00");
    await expect(top(page)).not.toContainText("El borrador cambió");
  });

  test("editar: si ya no es borrador, lo dice en lugar de abrir el formulario", async ({ page }) => {
    await open(page);
    await openDetail(page, 3);
    await expect.poll(async () => (await state(page)).details).toEqual([3]);
    await setValues(page, 3, { estatus: "Aplicado", folio: "COB-3" });
    await detail(page).getByRole("button", { name: "Editar", exact: true }).click();
    await expect(top(page)).toContainText("El cobro ya no está en borrador.");
    await expect(top(page).locator("form")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(dialogs(page)).toHaveCount(1);
    await expect(detail(page).getByRole("button", { name: "Editar" })).toHaveCount(0);
  });

  test("eliminar un borrador cierra sus diálogos, sin leer su detalle ni decir que «ya no existe»", async ({ page }) => {
    await open(page, { search: "?cliente=8", mode: { delete: "hold" } });
    await openAction(page, 3, "Eliminar");
    await top(page).getByRole("button", { name: "Eliminar borrador" }).click();
    await expect.poll(async () => (await writesOf(page, "delete")).length).toBe(1);
    await release(page, "delete");
    await expect(page.getByText("Borrador #3 eliminado")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
    await expect(menu(page, 3)).toHaveCount(0);
    // Tiempo para una lectura de más, que daría 404.
    await page.waitForTimeout(200);
    expect((await state(page)).details).toEqual([3, 3]);
    await page.getByRole("button", { name: "Limpiar filtros" }).click();
    await expect(menu(page, 1)).toBeVisible();
    await expect(menu(page, 3)).toHaveCount(0);
    // La apertura y la lectura previa al DELETE: ninguna después.
    expect((await state(page)).details).toEqual([3, 3]);
    await expect(gone(page, 3)).toHaveCount(0);
  });

  test("editar: usa la lectura fresca, y la lista y el detalle se releen", async ({ page }) => {
    await open(page, { search: "?cliente=8" });
    await expect(menu(page, 3)).toBeVisible();
    // Otra sesión cambió la línea: guardar la de la fila la perdería.
    await setValues(page, 3, {
      cobro_detalles: [
        {
          id: 31, cobro: 3, cxc: 900, importe_aplicado: "42.00", observaciones: null,
          created_at: "", factura_id: 5900, factura_folio: "F-9",
        },
      ],
    });
    await openDetail(page, 3);
    await setMode(page, { detail: "hold" });
    await detail(page).getByRole("button", { name: "Editar", exact: true }).click();
    await expect(top(page)).toContainText("Cargando borrador");
    await release(page, "detail");
    await expect(top(page)).toContainText("F-9");
    await expect(top(page)).not.toContainText("F-3");
    await top(page).getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page.getByText("Borrador #3 guardado")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(1);
    const [[, , payload]] = await writesOf(page, "save");
    expect(payload?.cobro_detalles).toEqual([
      { cxc: 900, importe_aplicado: "42.00", observaciones: null },
    ]);
    await expect(detail(page).locator("tbody tr")).toHaveText([/^F-9/]);
    await expect(row(page, 3)).toContainText("F-9");
  });

  test("si la lectura fresca falla, no se edita la fila vieja; si falla después, el formulario sigue", async ({ page }) => {
    await open(page);
    await openDetail(page, 3);
    await expect.poll(async () => (await state(page)).details).toEqual([3]);
    await setMode(page, { detail: "fail" });
    await detail(page).getByRole("button", { name: "Editar", exact: true }).click();
    await expect(top(page)).toContainText("No se pudo cargar el borrador");
    await page.keyboard.press("Escape");
    await expect(dialogs(page)).toHaveCount(1);

    await setMode(page, {});
    await detail(page).getByRole("button", { name: "Editar", exact: true }).click();
    await expect(top(page)).toContainText("F-3");
    await setMode(page, { detail: "fail" });
    await invalidate(page, "cobro-detail");
    await page.waitForTimeout(200);
    await expect(top(page)).toContainText("F-3");
  });

  test("un filtro en su primera carga se vuelve a pedir y trae el estado nuevo", async ({ page }) => {
    await open(page);
    await chooseAction(page, 1, "Timbrar REP");
    await setMode(page, { "7": "hold" });
    await changeUrl(page, "?cliente=7");
    await expect(tableBody(page)).toHaveAttribute("inert");
    await top(page).getByRole("button", { name: "Timbrar REP" }).click();
    await expect(page.getByText("REP del cobro COB-1 timbrado")).toBeVisible();
    await expect.poll(() => countRequests(page, C7)).toBe(2);
    await release(page, "7");
    await expect(tableBody(page)).not.toHaveAttribute("inert");
    await expect(row(page, 1)).toContainText("Timbrado");
  });

  test("mientras se timbra, un filtro nuevo carga sin esperar a Facturama", async ({ page }) => {
    await open(page);
    await chooseAction(page, 1, "Timbrar REP");
    await setMode(page, { "7": "hold", stamp: "hold" });
    await changeUrl(page, "?cliente=7");
    await top(page).getByRole("button", { name: "Timbrar REP" }).click();
    await expect.poll(async () => (await writesOf(page, "stamp")).length).toBe(1);
    await release(page, "7");
    await expect(tableBody(page)).not.toHaveAttribute("inert");
    await release(page, "stamp");
    await expect(row(page, 1)).toContainText("Timbrado");
  });

  test("la sección «Cobros» de la CxC muestra el REP y se actualiza con las acciones", async ({ page }) => {
    await open(page, { search: "?cliente=7", cxcId: 101 });
    const section = page.getByTestId("cxc");
    await expect(section).toContainText("COB-1");
    await expect(section).toContainText("Sin REP");
    await chooseAction(page, 1, "Timbrar REP");
    await top(page).getByRole("button", { name: "Timbrar REP" }).click();
    await expect(section).toContainText("Timbrado");
    await expect(section).not.toContainText("Sin REP");
  });
});

test.describe("un 404 durante una escritura", () => {
  /** Deja la lectura del diálogo en 404, sin tocar el resto de los modos. */
  const read404 = async (page: Page) => {
    await page.evaluate(() => {
      (window as unknown as HarnessWindow).__mode.detail = "missing";
    });
    await invalidate(page, "cobro-detail");
    await page.waitForTimeout(200);
  };

  test("no cierra el timbrado: se ve su resultado y, si el cobro sigue ahí, nada se cierra", async ({ page }) => {
    await open(page, { mode: { stamp: "hold" } });
    await openAction(page, 1, "Timbrar REP");
    await top(page).getByRole("button", { name: "Timbrar REP" }).click();
    await expect.poll(async () => (await writesOf(page, "stamp")).length).toBe(1);
    await read404(page);
    await expect(dialogs(page)).toHaveCount(2);
    await expect(top(page)).toContainText("Timbrando…");

    await setMode(page, {});
    await release(page, "stamp");
    await expect(page.getByText("REP del cobro COB-1 timbrado")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(1);
    await expect(detail(page)).toContainText("UUID-NUEVO");
    await expect(gone(page, 1)).toHaveCount(0);
  });

  test("no cierra el formulario que se guarda: si falla, avisa y entonces se cierra", async ({ page }) => {
    await open(page, { mode: { save: "hold" } });
    await openAction(page, 3, "Editar");
    await expect(top(page)).toContainText("F-3");
    await top(page).getByRole("button", { name: "Guardar borrador" }).click();
    await expect.poll(async () => (await writesOf(page, "save")).length).toBe(1);
    await read404(page);
    await expect(dialogs(page)).toHaveCount(2);
    await expect(top(page)).toContainText("F-3");

    await release(page, "save", 404);
    await expect(page.getByText("No encontrado.").first()).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
    await expect(gone(page, 3)).toBeVisible();
  });

  test("no cierra la cancelación", async ({ page }) => {
    await open(page, { mode: { cancel: "hold" } });
    await openAction(page, 1, "Cancelar cobro");
    await top(page).getByRole("textbox").fill("Se duplicó");
    await top(page).getByRole("button", { name: "Cancelar cobro" }).click();
    await expect.poll(async () => (await writesOf(page, "cancel")).length).toBe(1);
    await read404(page);
    await expect(dialogs(page)).toHaveCount(2);
    await setMode(page, {});
    await release(page, "cancel");
    await expect(page.getByText("Cobro COB-1 cancelado")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(1);
    await expect(detail(page)).toContainText("Se duplicó");
  });
});

test.describe("registrar un cobro", () => {
  const createDialog = (page: Page) => page.getByRole("dialog", { name: /Registrar Cobro/ });
  const submitButton = (page: Page) => createDialog(page).locator('button[type="submit"]');
  /** Con el botón: Escape desde un `<select>` no cierra un diálogo (EC-922). */
  const closeDialog = (page: Page) =>
    createDialog(page).getByRole("button", { name: "Cerrar" }).last().click();
  const pick = async (page: Page, item: RegExp) => {
    await top(page).getByRole("button", { name: item }).click();
    await top(page).getByRole("button", { name: "Confirmar selección" }).click();
    await expect(dialogs(page)).toHaveCount(1);
  };
  const fillForm = async (page: Page) => {
    await page.getByRole("button", { name: "+ Nuevo cobro" }).click();
    await createDialog(page).getByText("Seleccionar cliente...").click();
    await pick(page, /BETO/);
    // Paso 1: la CxC; Paso 2: la cuenta, ya filtrada a su moneda.
    await createDialog(page).getByRole("button", { name: /F-9/ }).click();
    await createDialog(page).getByRole("button", { name: "Continuar", exact: true }).click();
    await createDialog(page).locator('select[name="cuenta_bancaria"]').selectOption("3");
    await expect(createDialog(page)).toContainText("F-9");
  };

  test("aparece con su factura, que la respuesta del alta no trae, también en un filtro que aún cargaba", async ({ page }) => {
    await open(page);
    await expect(menu(page, 1)).toBeVisible();
    await setMode(page, { "8": "hold" });
    await cliente(page).selectOption("8");
    await expect(tableBody(page)).toHaveAttribute("inert");
    await fillForm(page);
    await submitButton(page).click();
    await expect(page.getByText("Cobro COB-9 registrado")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
    await expect.poll(() => countRequests(page, C8)).toBe(2);
    await release(page, "8");
    await expect(row(page, 9)).toContainText("F-9");
    // La lectura previa es solo de la edición (EC-1177).
    expect((await state(page)).details).toEqual([]);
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
    await expect.poll(async () => (await writesOf(page, "create")).length).toBe(1);
    await closeDialog(page);
    await expect(createDialog(page)).toBeVisible();
    expect(await writesOf(page, "create")).toHaveLength(1);
    await release(page, "create");
    await expect(createDialog(page)).toHaveCount(0);
  });

  // EC-1030: un alta sin respuesta queda PENDIENTE en la lista, con su clave y su
  // cuerpo exacto; "Reintentar envío" los reenvía y solo una respuesta
  // definitiva libera el módulo.
  const retryButton = (page: Page) => createDialog(page).getByRole("button", { name: "Reintentar envío" });
  /** El nombre de antes: el bloqueo ahora se resuelve reintentando el envío. */
  const recheck = retryButton;
  const draftButton = (page: Page) =>
    createDialog(page).getByRole("button", { name: "Guardar como borrador" });
  const notice = (page: Page) =>
    createDialog(page).getByRole("alert").filter({ hasText: "el cobro pudo haberse registrado" });
  const submissions = (page: Page) =>
    page.evaluate(() => (window as unknown as HarnessWindow).__submissions);
  const planCreate = (page: Page, plan: unknown[]) =>
    page.evaluate((next) => {
      (window as unknown as HarnessWindow).__createPlan = next;
    }, plan);
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  /** Cuántas filas del cobro creado hay en el servidor (nunca más de una). */
  const createdRows = (page: Page) =>
    page.evaluate(async () => {
      const harness = window as unknown as HarnessWindow & {
        __http: (method: string, url: string, data: unknown) => Promise<{ data: { id: number }[] }>;
      };
      const mode = harness.__mode;
      harness.__mode = {};
      try {
        const { data } = await harness.__http("get", "/finanzas/cobros/", {});
        return data.filter((item) => item.id === 9).length;
      } finally {
        harness.__mode = mode;
      }
    });
  /** Deja un alta sin respuesta con el botón dado y el diálogo abierto. */
  const loseResponse = async (page: Page, button = "Registrar cobro") => {
    await open(page);
    await expect(menu(page, 1)).toBeVisible();
    await fillForm(page);
    await setMode(page, { create: "cut" });
    await createDialog(page).getByRole("button", { name: button, exact: true }).click();
    await expect(notice(page)).toBeVisible();
    await setMode(page, {});
  };
  const reopen = async (page: Page) => {
    await closeDialog(page);
    await expect(createDialog(page)).toHaveCount(0);
    await page.getByRole("button", { name: "+ Nuevo cobro" }).click();
    await expect(createDialog(page)).toBeVisible();
  };

  for (const button of ["Registrar cobro", "Guardar como borrador"]) {
    test(`«${button}» sin respuesta: cerrar y reabrir conserva el aviso desde el Paso 1 y no deja capturar otro`, async ({ page }) => {
      await loseResponse(page, button);
      // La relectura de antes ya no existe: el aviso lo resuelve el reenvío.
      await expect(createDialog(page).getByRole("button", { name: "Volver a consultar" })).toHaveCount(0);
      await expect(createDialog(page)).not.toContainText("No se registró ningún cobro");
      await expect(submitButton(page)).toBeDisabled();
      await expect(draftButton(page)).toBeDisabled();
      await expect(createDialog(page).getByRole("button", { name: "Regresar" })).toBeDisabled();
      await createDialog(page)
        .locator("form")
        .evaluate((form: HTMLFormElement) => form.requestSubmit());

      await reopen(page);
      await expect(notice(page)).toBeVisible();
      await expect(retryButton(page)).toBeEnabled();
      await createDialog(page).getByText("Seleccionar cliente...").click();
      await pick(page, /BETO/);
      await createDialog(page).getByRole("button", { name: /F-9/ }).click();
      await expect(createDialog(page).getByRole("button", { name: "Continuar", exact: true })).toBeDisabled();
      await expect(createDialog(page).getByRole("button", { name: "Continuar sin facturas" })).toBeDisabled();
      expect(await submissions(page)).toHaveLength(1);
    });
  }

  test("«Reintentar envío» manda la misma clave y el mismo cuerpo; un 201 cierra como el alta normal", async ({ page }) => {
    await loseResponse(page);
    await reopen(page);
    await retryButton(page).click();
    await expect(page.getByText("Cobro COB-9 registrado")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
    await expect(row(page, 9)).toContainText("F-9");

    const [first, second] = await submissions(page);
    expect(first.key).toMatch(UUID);
    expect(typeof first.body).toBe("string");
    expect(second).toEqual(first);
    expect(await createdRows(page)).toBe(1);

    // Resuelto: el siguiente alta arranca libre y con otra clave.
    await page.getByRole("button", { name: "+ Nuevo cobro" }).click();
    await expect(notice(page)).toHaveCount(0);
  });

  test("un borrador sin facturas también queda pendiente y se resuelve reintentando", async ({ page }) => {
    await open(page);
    await page.getByRole("button", { name: "+ Nuevo cobro" }).click();
    await createDialog(page).getByText("Seleccionar cliente...").click();
    await pick(page, /BETO/);
    await createDialog(page).getByRole("button", { name: "Continuar sin facturas" }).click();
    await createDialog(page).locator('select[name="cuenta_bancaria"]').selectOption("3");
    await setMode(page, { create: "cut" });
    await draftButton(page).click();
    await expect(notice(page)).toBeVisible();
    await setMode(page, {});
    await reopen(page);
    await createDialog(page).getByText("Seleccionar cliente...").click();
    await pick(page, /BETO/);
    await expect(createDialog(page).getByRole("button", { name: "Continuar sin facturas" })).toBeDisabled();
    await retryButton(page).click();
    await expect(page.getByText("Borrador #9 guardado")).toBeVisible();
    const [first, second] = await submissions(page);
    expect(second).toEqual(first);
    expect(JSON.parse(first.body as string)).toMatchObject({ estatus: "Borrador", cobro_detalles: [] });
    expect(await createdRows(page)).toBe(1);
  });

  test("un 201 del cobro ya cancelado lo dice y libera", async ({ page }) => {
    await loseResponse(page);
    await setValues(page, 9, { estatus: "Cancelado" });
    await retryButton(page).click();
    await expect(page.getByText("El cobro se registró, pero después fue cancelado.")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
    await page.getByRole("button", { name: "+ Nuevo cobro" }).click();
    await expect(notice(page)).toHaveCount(0);
  });

  const RESOLVED: { name: string; reply: { status: number; data: unknown }; shown: string; hidden?: string }[] = [
    {
      name: "409 del cobro eliminado",
      reply: { status: 409, data: { detail: "El cobro registrado con este envío ya fue eliminado." } },
      shown: "El cobro registrado con este envío ya fue eliminado.",
    },
    {
      name: "404 sin acceso",
      reply: { status: 404, data: { detail: "No Cobro matches the given query." } },
      shown: "El cobro se registró, pero ya no tienes acceso a él.",
      hidden: "No Cobro matches",
    },
    {
      name: "400 de la clave",
      reply: {
        status: 400,
        data: { idempotency_key: ["Este cobro ya se registró con otros datos. Revisa el listado antes de registrar otro."] },
      },
      shown: "Este cobro ya se registró con otros datos. Revisa el listado antes de registrar otro.",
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
      await page.getByRole("button", { name: "+ Nuevo cobro" }).click();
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
      await expect(page.getByText("Cobro COB-9 registrado")).toBeVisible();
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
    const readsBefore = (await state(page)).cxcReads;
    await setMode(page, { create: "cut" });
    await submitButton(page).click();
    await expect(notice(page)).toBeVisible();
    await setMode(page, {});
    await expect.poll(() => countRequests(page, ALL)).toBeGreaterThan(listBefore);
    await expect.poll(async () => (await state(page)).cxcReads).toBeGreaterThan(readsBefore);
    // Sin reintentar, la fila del cobro que sí se registró ya está en la lista.
    await expect(menu(page, 9)).toHaveCount(1);

    const listAfterLost = await countRequests(page, ALL);
    await planCreate(page, ["lost"]);
    await retryButton(page).click();
    await expect(notice(page)).toContainText("Sigue sin llegar");
    await expect.poll(() => countRequests(page, ALL)).toBeGreaterThan(listAfterLost);
  });

  test("un 400 de saldo al reintentar se reparte en la línea, relee los saldos y libera", async ({ page }) => {
    await loseResponse(page);
    const readsBefore = (await state(page)).cxcReads;
    await planCreate(page, [
      { status: 400, data: { cobro_detalles: ["Importe 500.00 excede saldo 400.00 de la CxC 900."] } },
    ]);
    await retryButton(page).click();
    // El id de la CxC se reescribe con el folio de su factura, en la línea.
    await expect(createDialog(page)).toContainText("Importe 500.00 excede saldo 400.00 de la factura F-9.");
    await expect(notice(page)).toHaveCount(0);
    await expect(submitButton(page)).toBeEnabled();
    await expect.poll(async () => (await state(page)).cxcReads).toBeGreaterThan(readsBefore);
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
    await expect(page.getByText("Cobro COB-9 registrado")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
  });

  test("un error normal libera la clave: el siguiente envío lleva una nueva", async ({ page }) => {
    await open(page);
    await fillForm(page);
    await planCreate(page, [{ status: 400, data: { cliente: ["No es válido."] } }]);
    await submitButton(page).click();
    await expect(createDialog(page)).toContainText("No se registró ningún cobro");
    await expect(notice(page)).toHaveCount(0);
    await submitButton(page).click();
    await expect(page.getByText("Cobro COB-9 registrado")).toBeVisible();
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

  test("sin conexión queda pendiente; al volver, «Reintentar envío» lo resuelve", async ({ page, context }) => {
    await open(page);
    await expect(menu(page, 1)).toBeVisible();
    await fillForm(page);
    await setMode(page, { create: "hold" });
    await submitButton(page).click();
    await expect.poll(async () => (await submissions(page)).length).toBe(1);
    // La conexión se cae con la petición en curso (sin ella, ni siquiera saldría).
    await context.setOffline(true);
    await release(page, "create", 504);
    await expect(notice(page)).toBeVisible();
    await expect(submitButton(page)).toBeDisabled();

    await context.setOffline(false);
    // Que la conexión vuelva no basta: lo decide el reenvío.
    await expect(submitButton(page)).toBeDisabled();
    await retryButton(page).click();
    await expect(page.getByText("Cobro COB-9 registrado")).toBeVisible();
    expect(await createdRows(page)).toBe(1);
  });

  test("el bloqueo no impide cerrar el formulario", async ({ page }) => {
    await open(page);
    await fillForm(page);
    await setMode(page, { create: "cut", cxc: "fail" });
    await submitButton(page).click();
    await expect(recheck(page)).toBeVisible();
    await closeDialog(page);
    await expect(createDialog(page)).toHaveCount(0);
  });

  test("un rechazo del backend sigue diciendo que no se registró nada y no relee", async ({ page }) => {
    await open(page, { mode: { create: "reject" } });
    await fillForm(page);
    await submitButton(page).click();
    await expect(createDialog(page)).toContainText("No se registró ningún cobro");
    expect(await countRequests(page, ALL)).toBe(1);
    await expect(submitButton(page)).toBeEnabled();
  });

  test("editar sin respuesta tampoco afirma que no se guardó nada", async ({ page }) => {
    await open(page, { mode: { save: "cut" } });
    await openAction(page, 3, "Editar");
    await expect(top(page)).toContainText("F-3");
    await top(page).getByRole("button", { name: "Guardar borrador" }).click();
    await expect(top(page)).toContainText("los cambios del cobro pudieron haberse guardado");
    await expect(top(page)).not.toContainText("No se guardó ningún cambio");
    await expect(top(page).locator('button[type="submit"]')).toBeEnabled();
  });
});

/**
 * Una acción termina y enseguida se abre otro diálogo del MISMO cobro. En la
 * pasada de render en que se abre, `useDialogRecord` aún trae la copia de la
 * apertura anterior (`useDialogSession` ajusta en render): nada debe decidirse
 * ni copiarse de ahí (EC-1006, pólizas).
 */
test.describe("otra acción sobre el MISMO registro", () => {
  const anyGone = (page: Page) => page.getByText(/ya no existe o no tienes acceso/);
  /** Tras esperar un poco, siguen abiertos los mismos diálogos y nada se dio por borrado. */
  const staysOpen = async (page: Page, count: number) => {
    await page.waitForTimeout(100);
    await expect(dialogs(page)).toHaveCount(count);
    await expect(anyGone(page)).toHaveCount(0);
  };
  const cancelCobro = async (page: Page, folio: string) => {
    await expect(top(page)).toContainText(folio);
    await top(page).getByRole("textbox").fill("Se duplicó");
    await top(page).getByRole("button", { name: "Cancelar cobro" }).click();
    await expect(page.getByText(`Cobro ${folio} cancelado`)).toBeVisible();
    await expect(dialogs(page)).toHaveCount(1);
    await expect(detail(page)).toContainText("Se duplicó");
  };
  const applyDraft = async (page: Page) => {
    await openAction(page, 3, "Aplicar");
    await top(page).getByRole("button", { name: "Aplicar cobro" }).click();
    await expect(page.getByText("Cobro COB-3 aplicado")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(1);
  };

  test("timbrar el REP desde la fila, enseguida ver detalle y cancelar el REP", async ({ page }) => {
    await open(page);
    await chooseAction(page, 1, "Timbrar REP");
    await top(page).getByRole("button", { name: "Timbrar REP" }).click();
    await expect(page.getByText("REP del cobro COB-1 timbrado")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);

    await openDetail(page, 1);
    await expect(detail(page)).toContainText("UUID-NUEVO");
    await staysOpen(page, 1);
    await expect(detail(page)).toContainText("UUID-NUEVO");
    await detail(page).getByRole("button", { name: "Cancelar REP", exact: true }).click();
    await expect(dialogs(page)).toHaveCount(2);
    await staysOpen(page, 2);
    await expect(top(page)).toContainText("COB-1");
    await top(page).locator("select").selectOption("02");
    await top(page).getByRole("textbox").fill("Se timbró de más");
    await top(page).getByRole("button", { name: "Cancelar REP" }).click();
    await expect(page.getByText("REP del cobro COB-1 cancelado ante el SAT")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(1);
    await expect(detail(page)).toContainText("Cancelado ante el SAT");
    expect(await writesOf(page, "stamp")).toHaveLength(1);
    expect((await writesOf(page, "cancel-rep")).map(([, id]) => id)).toEqual([1]);
  });

  test("aplicar un borrador y enseguida cancelarlo desde el detalle", async ({ page }) => {
    await open(page);
    await applyDraft(page);
    await detail(page).getByRole("button", { name: "Cancelar cobro", exact: true }).click();
    await expect(dialogs(page)).toHaveCount(2);
    await staysOpen(page, 2);
    await cancelCobro(page, "COB-3");
    expect(await writesOf(page, "save")).toHaveLength(1);
    expect((await writesOf(page, "cancel")).map(([, id, data]) => [id, data])).toEqual([
      [3, { motivo: "Se duplicó" }],
    ]);
  });

  test("aplicar, cerrar el detalle, reabrirlo desde la fila y cancelar", async ({ page }) => {
    await open(page);
    await applyDraft(page);
    await page.keyboard.press("Escape");
    await expect(dialogs(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Ver acciones de COB-3", exact: true, includeHidden: true }).click();
    await page.getByRole("menuitem", { name: "Ver detalle" }).click();
    await expect(detail(page)).toContainText("COB-3");
    await expect(detail(page)).toContainText("Aplicado");
    await staysOpen(page, 1);
    await expect(detail(page).getByRole("button", { name: "Aplicar", exact: true })).toHaveCount(0);
    await detail(page).getByRole("button", { name: "Cancelar cobro", exact: true }).click();
    await expect(dialogs(page)).toHaveCount(2);
    await staysOpen(page, 2);
    await cancelCobro(page, "COB-3");
    expect((await writesOf(page, "cancel")).map(([, id]) => id)).toEqual([3]);
  });

  test("cancelar el cobro y enseguida reabrir su detalle", async ({ page }) => {
    await open(page);
    await openAction(page, 1, "Cancelar cobro");
    await cancelCobro(page, "COB-1");
    await page.keyboard.press("Escape");
    await expect(dialogs(page)).toHaveCount(0);
    await openDetail(page, 1);
    await expect(detail(page)).toContainText("Se duplicó");
    await staysOpen(page, 1);
    await expect(detail(page)).toContainText("Se duplicó");
    await expect(detail(page).getByRole("button", { name: "Cancelar cobro", exact: true })).toHaveCount(0);
    expect((await writesOf(page, "cancel")).map(([, id]) => id)).toEqual([1]);
  });

  // Mismo caso que el de emitir en notas de crédito: la confirmación se abre
  // desde la fila con la copia de la apertura anterior todavía en el hook.
  test("tras ver el detalle y cerrarlo, «Timbrar REP» desde la fila nombra el folio actual", async ({ page }) => {
    await open(page);
    await openDetail(page, 1);
    await expect.poll(async () => (await state(page)).details).toEqual([1]);
    await page.keyboard.press("Escape");
    await expect(dialogs(page)).toHaveCount(0);
    // Otra sesión le cambió el folio; la lista se relee, el detalle (cerrado) no.
    await setValues(page, 1, { folio: "COB-77" });
    await invalidate(page, "cobros");
    const renamed = page.getByRole("button", { name: "Ver acciones de COB-77", exact: true, includeHidden: true });
    await expect(renamed).toHaveCount(1);
    await renamed.click();
    await page.getByRole("menuitem", { name: "Timbrar REP" }).click();
    await expect(top(page)).toContainText("del cobro COB-77 ante el SAT");
    await staysOpen(page, 1);
    await top(page).getByRole("button", { name: "Timbrar REP" }).click();
    await expect(page.getByText("REP del cobro COB-77 timbrado")).toBeVisible();
    expect(await writesOf(page, "stamp")).toHaveLength(1);
  });
});

/**
 * EC-1167: guardar un borrador reemplaza TODAS sus líneas, así que ni «Editar» ni
 * «Aplicar» pueden partir de lo leído antes de que termine otra escritura del
 * mismo cobro. El borrador 3 tiene 100 y una visita anterior guarda 42.
 */
test.describe("un cambio anterior del mismo cobro sigue en curso", () => {
  const WAITING = "Todavía se está procesando un cambio anterior de este cobro";
  const amount = (page: Page) => top(page).getByLabel("Importe a aplicar");
  const saveDraft = (page: Page) => top(page).getByRole("button", { name: "Guardar borrador" });
  const confirmApply = (page: Page) => top(page).getByRole("button", { name: "Aplicar cobro" });
  const amountsOf = async (page: Page) =>
    (await writesOf(page, "save")).map(([, , payload]) => [
      payload?.estatus,
      ...(payload?.cobro_detalles as { importe_aplicado: string }[]).map((line) => line.importe_aplicado),
    ]);
  /** Lo que quedó pendiente en la página ya se aplicó. */
  const settle = (page: Page) => page.waitForTimeout(200);
  /** Sale de Cobros (Atrás) y vuelve, con la misma caché. */
  const leaveAndReturn = async (page: Page) => {
    const show = (shown: boolean) =>
      page.evaluate((next) => (window as unknown as HarnessWindow).__showList(next), shown);
    await show(false);
    await expect(page.getByText("Otra pantalla")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
    await show(true);
    await expect(menu(page, 3)).toBeVisible();
  };
  const typeAndSave = async (page: Page) => {
    await openAction(page, 3, "Editar");
    await expect(amount(page)).toHaveValue("100.00");
    await amount(page).fill("42");
    await saveDraft(page).click();
    await expect.poll(async () => (await writesOf(page, "save")).length).toBe(1);
  };
  /** Guarda 42, sale con el `PATCH` retenido y vuelve. */
  const leaveWhileSaving = async (page: Page) => {
    await open(page, { mode: { save: "hold" } });
    await typeAndSave(page);
    await leaveAndReturn(page);
  };
  /** Dispara `action` (con su botón `confirm`), sale con ella retenida y vuelve. */
  const leaveDuring = async (page: Page, key: string, action: string, confirm: string) => {
    await open(page, { mode: { [key]: "hold" } });
    await openAction(page, 3, action);
    await top(page).getByRole("button", { name: confirm }).click();
    await expect.poll(async () => (await writesOf(page, key)).length).toBe(1);
    await leaveAndReturn(page);
  };

  test("editar espera al guardado, abre con sus líneas y guardar las conserva", async ({ page }) => {
    await leaveWhileSaving(page);
    await openAction(page, 3, "Editar");
    await settle(page);
    await expect(amount(page)).toHaveCount(0);
    await expect(top(page)).toContainText(WAITING);

    await release(page, "save");
    await expect(amount(page)).toHaveValue("42.00");
    await saveDraft(page).click();
    await expect(dialogs(page)).toHaveCount(1);
    expect(await amountsOf(page)).toEqual([["Borrador", "42.00"], ["Borrador", "42.00"]]);
  });

  test("aplicar no envía nada mientras tanto y después pide confirmar con las líneas nuevas", async ({ page }) => {
    await leaveWhileSaving(page);
    await openAction(page, 3, "Aplicar");
    await settle(page);
    await expect(confirmApply(page)).toBeDisabled();
    await expect(top(page)).toContainText(WAITING);

    await release(page, "save");
    await expect(confirmApply(page)).toBeEnabled();
    await expect(top(page)).not.toContainText(WAITING);
    // Terminar la espera no confirma por el usuario.
    await settle(page);
    expect(await amountsOf(page)).toEqual([["Borrador", "42.00"]]);

    await confirmApply(page).click();
    await expect(top(page)).toContainText("El borrador cambió desde que abriste esta confirmación");
    await expect(top(page).locator("li")).toHaveText([/^F-3.*42\.00/]);
    expect(await amountsOf(page)).toEqual([["Borrador", "42.00"]]);
    await confirmApply(page).click();
    await expect(page.getByText("Cobro COB-3 aplicado")).toBeVisible();
    expect(await amountsOf(page)).toEqual([["Borrador", "42.00"], ["Aplicado", "42.00"]]);
  });

  test("aplicar revisa el candado en el clic, antes de que el botón se pinte deshabilitado", async ({ page }) => {
    await open(page, { mode: { save: "hold" } });
    await openAction(page, 3, "Aplicar");
    // En el mismo tick: empieza otra escritura del cobro y se confirma.
    await page.evaluate(() => {
      const { __client } = window as unknown as {
        __client: { getMutationCache: () => { build: (...args: unknown[]) => { execute: (v: unknown) => unknown } } };
      };
      void __client
        .getMutationCache()
        .build(__client, { mutationKey: ["save-cobro", 3], mutationFn: () => new Promise(() => {}) })
        .execute(undefined);
      const buttons = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')];
      const confirm = buttons.find((button) => button.textContent === "Aplicar cobro")!;
      if (confirm.disabled) throw new Error("El botón ya estaba deshabilitado");
      confirm.click();
    });
    await expect(top(page)).toContainText(WAITING);
    await settle(page);
    expect(await writesOf(page, "save")).toEqual([]);
    // Solo la lectura de la apertura: tampoco empezó la lectura previa.
    expect((await state(page)).details).toEqual([3]);
  });

  test("si el guardado anterior falla, editar abre con lo que sigue guardado", async ({ page }) => {
    await leaveWhileSaving(page);
    await openAction(page, 3, "Editar");
    await expect(top(page)).toContainText(WAITING);
    await setValues(page, 3, { observaciones: "vigente" });
    await release(page, "save", 500);
    await expect(amount(page)).toHaveValue("100.00");
    await expect(top(page).getByText("vigente")).toBeVisible();
  });

  test("tras un PATCH sin respuesta, no se usa una lectura que salió antes", async ({ page }) => {
    await open(page, { mode: { save: "hold" } });
    await typeAndSave(page);
    await setMode(page, { save: "hold", detail: "old" });
    await leaveAndReturn(page);
    await openAction(page, 3, "Editar");
    await expect(top(page)).toContainText(WAITING);

    // La revisión del formulario anterior tarda: no es ella quien cancela la lectura.
    await setMode(page, { all: "hold" });
    await release(page, "save", "cut");
    await expect(top(page)).not.toContainText(WAITING);
    await release(page, "detail");
    await expect(amount(page)).toHaveValue("42.00");
    // Al terminar esa revisión, el formulario abierto sigue igual.
    await release(page, "all");
    await settle(page);
    await expect(amount(page)).toHaveValue("42.00");
  });

  test("editar mientras se aplica: espera y dice que ya no está en borrador", async ({ page }) => {
    await leaveDuring(page, "save", "Aplicar", "Aplicar cobro");
    await openAction(page, 3, "Editar");
    await settle(page);
    await expect(top(page)).toContainText(WAITING);
    await release(page, "save");
    await expect(top(page)).toContainText("El cobro ya no está en borrador.");
    await expect(amount(page)).toHaveCount(0);
  });

  test("editar mientras se elimina: espera y se cierra porque ya no existe", async ({ page }) => {
    await leaveDuring(page, "delete", "Eliminar", "Eliminar borrador");
    // Una lectura que salió antes de eliminarse tampoco abre el formulario.
    await setMode(page, { delete: "hold", detail: "old" });
    await openAction(page, 3, "Editar");
    await settle(page);
    await expect(top(page)).toContainText(WAITING);
    await setMode(page, {});
    await release(page, "delete");
    await settle(page);
    await release(page, "detail");
    await expect(gone(page, 3)).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
  });

  test("el detalle abierto mientras se elimina se cierra porque ya no existe", async ({ page }) => {
    await leaveDuring(page, "delete", "Eliminar", "Eliminar borrador");
    await setMode(page, { delete: "hold", detail: "old" });
    const before = (await state(page)).details.length;
    await openDetail(page, 3);
    await expect.poll(async () => (await state(page)).details.length).toBe(before + 1);
    await setMode(page, {});
    await release(page, "delete");
    await expect(page.getByText("Borrador #3 eliminado")).toBeVisible();
    await expect(gone(page, 3)).toBeVisible();
    await expect(dialogs(page)).toHaveCount(0);
    // La lectura vieja que llega al final no lo resucita.
    await release(page, "detail");
    await settle(page);
    await expect(dialogs(page)).toHaveCount(0);
  });

  test.describe("el cobro cambia mientras cargan las CxC", () => {
    const setKeyMode = (page: Page, key: string, mode: Mode[string]) =>
      page.evaluate(
        ([k, m]) => {
          (window as unknown as HarnessWindow).__mode[k] = m as Mode[string];
        },
        [key, mode] as const,
      );
    const detailReads = async (page: Page) => (await state(page)).details.length;
    /** Repite la lectura del detalle, como la revisión del formulario anterior, y espera a que salga. */
    const reread = async (page: Page) => {
      const before = await detailReads(page);
      await page.evaluate(() => {
        void (window as unknown as HarnessWindow).__client.invalidateQueries({ queryKey: ["cobro-detail"] });
      });
      expect(await detailReads(page)).toBeGreaterThan(before);
    };
    /** El `PATCH` con 42 se corta, la apertura lee 100 con las CxC retenidas y el backend confirma después. */
    const confirmLate = async (page: Page) => {
      await leaveWhileSaving(page);
      await openAction(page, 3, "Editar");
      await expect(top(page)).toContainText(WAITING);
      await setMode(page, { save: "hold", cxc: "hold" });
      const before = await detailReads(page);
      await release(page, "save", 504);
      await expect.poll(() => detailReads(page)).toBeGreaterThan(before);
      await settle(page);
      await expect(top(page)).toContainText("Cargando borrador");
      await setValues(page, 3, {
        total_cobrado: "42.00",
        cobro_detalles: [
          {
            id: 39, cobro: 3, cxc: 300, importe_aplicado: "42.00", observaciones: null,
            created_at: "", factura_id: 5300, factura_folio: "F-3",
          },
        ],
      });
    };

    test("abre con la última lectura, y guardar la conserva", async ({ page }) => {
      await confirmLate(page);
      await reread(page);
      await settle(page);
      await release(page, "cxc");
      await expect(amount(page)).toHaveValue("42.00");
      await saveDraft(page).click();
      await expect(dialogs(page)).toHaveCount(1);
      expect((await amountsOf(page)).at(-1)).toEqual(["Borrador", "42.00"]);
    });

    test("si las CxC llegan durante otra lectura del cobro, también la espera", async ({ page }) => {
      await confirmLate(page);
      await setKeyMode(page, "detail", "hold");
      await reread(page);
      await release(page, "cxc");
      await settle(page);
      await expect(amount(page)).toHaveCount(0);
      await expect(top(page)).toContainText("Cargando borrador");
      await release(page, "detail");
      await expect(amount(page)).toHaveValue("42.00");
      await saveDraft(page).click();
      await expect(dialogs(page)).toHaveCount(1);
      expect((await amountsOf(page)).at(-1)).toEqual(["Borrador", "42.00"]);
    });

    test("si la última lectura falla, muestra el error y no la anterior", async ({ page }) => {
      await confirmLate(page);
      await setKeyMode(page, "detail", "fail");
      await reread(page);
      await expect(top(page)).toContainText("No se pudo cargar el borrador");
      await release(page, "cxc");
      await settle(page);
      await expect(amount(page)).toHaveCount(0);
      await expect(top(page)).toContainText("No se pudo cargar el borrador");
    });

    test("si ya no es borrador, lo dice sin esperar las CxC", async ({ page }) => {
      await open(page, { mode: { cxc: "hold" } });
      await openDetail(page, 3);
      await setValues(page, 3, { estatus: "Aplicado", folio: "COB-3" });
      await detail(page).getByRole("button", { name: "Editar", exact: true }).click();
      await expect(top(page)).toContainText("El cobro ya no está en borrador.");
    });

    test("ya abierto, ni otra lectura ni un cambio de estatus reinician o quitan el formulario", async ({ page }) => {
      await open(page);
      await openAction(page, 3, "Editar");
      await amount(page).fill("42");
      await setKeyMode(page, "detail", "hold");
      await reread(page);
      await settle(page);
      await expect(amount(page)).toHaveValue("42");
      await setValues(page, 3, { estatus: "Aplicado", folio: "COB-3" });
      await release(page, "detail");
      await settle(page);
      await expect(amount(page)).toHaveValue("42");
      await setKeyMode(page, "detail", "fail");
      await reread(page);
      await settle(page);
      await expect(amount(page)).toHaveValue("42");
    });
  });

  // `useCobroAction` distingue la acción propia de la de otra visita solo para
  // «Aplicar»: el candado del REP sigue contando las dos.
  for (const [key, id, action, busy] of [
    ["stamp", 1, "Timbrar REP", "Timbrando…"],
    ["cancel-rep", 2, "Cancelar REP", "Cancelando…"],
  ] as const) {
    test(`«${action}» en curso: al volver no se puede enviar otra vez`, async ({ page }) => {
      await open(page, { mode: { [key]: "hold" } });
      const confirm = async () => {
        if (key === "cancel-rep") {
          await top(page).locator("select").selectOption("02");
          await top(page).getByRole("textbox").fill("Se timbró de más");
        }
        await top(page).getByRole("button", { name: action }).click();
      };
      await openAction(page, id, action);
      await confirm();
      await expect.poll(async () => (await writesOf(page, key)).length).toBe(1);
      await leaveAndReturn(page);

      await openAction(page, id, action);
      const button = top(page).getByRole("button", { name: busy });
      await expect(button).toBeDisabled();
      await button.click({ force: true });
      await settle(page);
      expect(await writesOf(page, key)).toHaveLength(1);

      // Al terminar, la lectura previa encuentra el cambio: tampoco se repite.
      await release(page, key);
      await expect(top(page).getByRole("button", { name: action })).toBeVisible();
      await confirm();
      await expect(dialogs(page)).toHaveCount(1);
      expect(await writesOf(page, key)).toHaveLength(1);
    });
  }

  const closings: [string, string, (page: Page) => Promise<void>][] = [
    ["Editar", "la X", (page) => top(page).getByRole("button", { name: "Cerrar diálogo" }).click()],
    ["Editar", "Escape", (page) => page.keyboard.press("Escape")],
    ["Editar", "«Cerrar»", (page) => top(page).getByRole("button", { name: "Cerrar", exact: true }).click()],
    ["Aplicar", "Escape", (page) => page.keyboard.press("Escape")],
    ["Aplicar", "«Volver»", (page) => top(page).getByRole("button", { name: "Volver" }).click()],
  ];
  for (const [action, how, close] of closings) {
    test(`«${action}» se puede cerrar con ${how} mientras espera, y al reabrir vuelve a esperar`, async ({ page }) => {
      await leaveWhileSaving(page);
      await openAction(page, 3, action);
      await expect(top(page)).toContainText(WAITING);
      await close(page);
      await expect(dialogs(page)).toHaveCount(1);
      await detail(page).getByRole("button", { name: action, exact: true }).click();
      await expect(top(page)).toContainText(WAITING);
    });
  }

  test("aplicar con la aplicación anterior en curso también espera y se puede cerrar", async ({ page }) => {
    await leaveDuring(page, "save", "Aplicar", "Aplicar cobro");
    await openAction(page, 3, "Aplicar");
    await expect(top(page)).toContainText(WAITING);
    await expect(confirmApply(page)).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(dialogs(page)).toHaveCount(1);
  });

  test("el guardado de esta apertura no desmonta el formulario", async ({ page }) => {
    await open(page, { mode: { save: "hold" } });
    await typeAndSave(page);
    await settle(page);
    await expect(amount(page)).toHaveValue("42");
    await expect(top(page)).not.toContainText(WAITING);
    // Tampoco se cierra a medio guardar, y un rechazo conserva lo capturado.
    await page.keyboard.press("Escape");
    await expect(dialogs(page)).toHaveCount(2);
    await release(page, "save", 400);
    await expect(saveDraft(page)).toBeEnabled();
    await expect(amount(page)).toHaveValue("42");
  });

  test("la aplicación de esta apertura no se bloquea a sí misma ni se puede cerrar", async ({ page }) => {
    await open(page, { mode: { save: "hold" } });
    await openAction(page, 3, "Aplicar");
    // Escape en el mismo tick del clic: `busy` aún no se pinta.
    await confirmApply(page).evaluate((button: HTMLButtonElement) => {
      button.click();
      button.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    });
    await expect.poll(async () => (await writesOf(page, "save")).length).toBe(1);
    await expect(top(page)).toContainText("Aplicando…");
    await expect(top(page)).not.toContainText(WAITING);
    await page.keyboard.press("Escape");
    await expect(dialogs(page)).toHaveCount(2);
    await release(page, "save");
    await expect(page.getByText("Cobro COB-3 aplicado")).toBeVisible();
    await expect(dialogs(page)).toHaveCount(1);
  });
});

/** EC-1167: la moneda y el saldo de las líneas salen del listado de CxC de ESTA apertura. */
test.describe("las CxC al editar un borrador", () => {
  const amount = (page: Page) => top(page).getByLabel("Importe a aplicar");
  const CXC_ERROR = "No se pudieron cargar las cuentas por cobrar";
  const clickEdit = (page: Page) =>
    detail(page).getByRole("button", { name: "Editar", exact: true }).click();
  /** Abre el detalle, que deja en caché el listado de CxC. */
  const openWithCachedCxcs = async (page: Page) => {
    await openDetail(page, 3);
    await expect.poll(async () => (await state(page)).cxcReads).toBe(1);
    await expect(detail(page).getByText("Consultando las cuentas por cobrar")).toHaveCount(0);
  };

  test("una CxC que faltaba en la copia en caché aparece, y el cobro se puede aplicar", async ({ page }) => {
    await open(page);
    await hide(page, { cxc: [300] });
    await openWithCachedCxcs(page);
    await hide(page, {});
    await setMode(page, { cxc: "hold" });
    await clickEdit(page);
    // No se siembra con la copia mientras llega la lectura.
    await page.waitForTimeout(200);
    await expect(top(page)).toContainText("Cargando borrador");
    await expect(amount(page)).toHaveCount(0);

    await release(page, "cxc");
    await expect(amount(page)).toHaveValue("100.00");
    await top(page).getByRole("button", { name: "Aplicar cobro" }).click();
    await expect(page.getByText("Cobro COB-3 aplicado")).toBeVisible();
  });

  test("si esa lectura falla, muestra el error y no la copia; al reabrir se recupera", async ({ page }) => {
    await open(page);
    await openWithCachedCxcs(page);
    await setMode(page, { cxc: "fail" });
    await clickEdit(page);
    await expect(top(page)).toContainText(CXC_ERROR);
    await expect(amount(page)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(dialogs(page)).toHaveCount(1);
    await setMode(page, {});
    await clickEdit(page);
    await expect(amount(page)).toHaveValue("100.00");
  });

  for (const outcome of ["ok", "fail"] as const) {
    test(`una relectura posterior (${outcome}) no reinicia ni quita el formulario`, async ({ page }) => {
      await open(page);
      await openWithCachedCxcs(page);
      await clickEdit(page);
      await amount(page).fill("42");
      await setMode(page, { cxc: "hold" });
      const before = (await state(page)).cxcReads;
      await page.evaluate(() => {
        void (window as unknown as HarnessWindow).__client.invalidateQueries({ queryKey: ["accounts-receivable"] });
      });
      await expect.poll(async () => (await state(page)).cxcReads).toBeGreaterThan(before);
      await expect(amount(page)).toHaveValue("42");
      if (outcome === "ok") await release(page, "cxc");
      else await release(page, "cxc", 400);
      await page.waitForTimeout(200);
      await expect(amount(page)).toHaveValue("42");
      await expect(top(page)).not.toContainText(CXC_ERROR);
    });
  }
});

/**
 * EC-1177: guardar reemplaza TODAS las líneas, así que un borrador que cambió
 * después de abrirse no se guarda ni se aplica. El formulario queda abierto y
 * bloqueado, con la nota junto a los botones.
 */
test.describe("el borrador cambió después de abrirlo", () => {
  const CHANGED = "vuelve a abrir el borrador para partir de los datos actuales";
  const NOT_DRAFT = "Cierra esta ventana para ver sus datos actuales";
  const UNCONFIRMED = "los cambios del cobro pudieron haberse guardado";
  const amount = (page: Page) => top(page).getByLabel("Importe a aplicar");
  const saveDraft = (page: Page) => top(page).getByRole("button", { name: "Guardar borrador" });
  const apply = (page: Page) => top(page).getByRole("button", { name: "Aplicar cobro" });
  const note = (page: Page, text: string) => top(page).getByRole("alert").filter({ hasText: text });
  const saves = async (page: Page) =>
    (await writesOf(page, "save")).map(([, , payload]) => [
      payload?.estatus,
      ...(payload?.cobro_detalles as { importe_aplicado: string }[]).map((line) => line.importe_aplicado),
    ]);
  const detailReads = async (page: Page) => (await state(page)).details.length;
  const settle = (page: Page) => page.waitForTimeout(200);
  /** El borrador en el servidor, con otro importe: lo guardó alguien más. */
  const storeAmount = (page: Page, importe: string, values: Record<string, unknown> = {}) =>
    setValues(page, 3, {
      total_cobrado: importe,
      cobro_detalles: [
        {
          id: 39, cobro: 3, cxc: 300, importe_aplicado: importe, observaciones: null,
          created_at: "", factura_id: 5300, factura_folio: "F-3",
        },
      ],
      ...values,
    });
  const edit = async (page: Page, importe = "100.00") => {
    await openAction(page, 3, "Editar");
    await expect(amount(page)).toHaveValue(importe);
  };
  const reopen = async (page: Page) => {
    await top(page).getByRole("button", { name: "Cancelar", exact: true }).click();
    await expect(dialogs(page)).toHaveCount(1);
    await detail(page).getByRole("button", { name: "Editar", exact: true }).click();
  };
  /** Bloqueado, sin otro envío y con lo capturado a la vista. */
  const expectBlocked = async (page: Page, sent: string[][], text = CHANGED) => {
    await expect(note(page, text)).toBeVisible();
    await expect(saveDraft(page)).toBeDisabled();
    await expect(apply(page)).toBeDisabled();
    for (const button of [saveDraft(page), apply(page)]) {
      await expect(button).toHaveAccessibleDescription(new RegExp(text));
    }
    expect(await saves(page)).toEqual(sent);
  };

  test("guardado sin respuesta que se confirma después de reabrir: no se envía otro", async ({ page }) => {
    await open(page, { mode: { save: "hold" } });
    await edit(page);
    await amount(page).fill("42");
    await saveDraft(page).click();
    await expect.poll(async () => (await saves(page)).length).toBe(1);
    await release(page, "save", 504);
    await expect(top(page)).toContainText(UNCONFIRMED);
    await expect(saveDraft(page)).toBeEnabled();
    await reopen(page);
    await expect(amount(page)).toHaveValue("100.00");
    await storeAmount(page, "42.00");
    await saveDraft(page).click();
    await expectBlocked(page, [["Borrador", "42.00"]]);
  });

  test("recarga de la página durante el guardado: no se envía otro", async ({ page }) => {
    await open(page, { mode: { save: "hold" } });
    await edit(page);
    await amount(page).fill("42");
    await saveDraft(page).click();
    await expect.poll(async () => (await saves(page)).length).toBe(1);
    await page.evaluate(() => (window as unknown as HarnessWindow).__reload());
    await edit(page);
    await release(page, "save");
    await settle(page);
    await saveDraft(page).click();
    await expectBlocked(page, [["Borrador", "42.00"]]);
  });

  for (const action of ["Guardar borrador", "Aplicar cobro"]) {
    test(`otra sesión lo guardó: «${action}» no envía; al reabrir carga lo vigente y se guarda`, async ({ page }) => {
      await open(page);
      await edit(page);
      await amount(page).fill("77");
      await storeAmount(page, "42.00");
      await top(page).getByRole("button", { name: action }).click();
      await expectBlocked(page, []);
      // La relectura llega al detalle de abajo, no al formulario.
      await expect(detail(page)).toContainText("42.00");
      await expect(amount(page)).toHaveValue("77");
      // Descartar el banner o editar no lo desbloquea.
      await expect(top(page).getByLabel("Descartar aviso")).toHaveCount(0);
      await amount(page).fill("78");
      await expectBlocked(page, []);

      await reopen(page);
      await expect(amount(page)).toHaveValue("42.00");
      await expect(note(page, CHANGED)).toHaveCount(0);
      await saveDraft(page).click();
      await expect(page.getByText("Borrador #3 guardado")).toBeVisible();
      expect(await saves(page)).toEqual([["Borrador", "42.00"]]);
    });
  }

  test("bloqueado, Enter tampoco envía ni vuelve a leer", async ({ page }) => {
    await open(page);
    await edit(page);
    await storeAmount(page, "42.00");
    await amount(page).press("Enter");
    await expectBlocked(page, []);
    await settle(page);
    const reads = await detailReads(page);
    await amount(page).press("Enter");
    // Sin pasar por el botón deshabilitado, que ya frena al navegador.
    await top(page).locator("form").evaluate((form: HTMLFormElement) =>
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
    );
    await settle(page);
    expect(await detailReads(page)).toBe(reads);
    expect(await saves(page)).toEqual([]);
  });

  test("un guardado ajeno sin cambios también cuenta", async ({ page }) => {
    await open(page);
    await edit(page);
    await setValues(page, 3, {});
    await saveDraft(page).click();
    await expectBlocked(page, []);
  });

  for (const edited of [false, true]) {
    test(`reintento propio de un guardado que sí quedó${edited ? ", con algo editado después" : ""}: se envía`, async ({ page }) => {
      await open(page, { mode: { save: "cutOnce" } });
      await edit(page);
      await amount(page).fill("42");
      await saveDraft(page).click();
      await expect(top(page)).toContainText(UNCONFIRMED);
      await expect(saveDraft(page)).toBeEnabled();
      if (edited) await amount(page).fill("43");
      await saveDraft(page).click();
      await expect(page.getByText("Borrador #3 guardado")).toBeVisible();
      await expect(dialogs(page)).toHaveCount(1);
      expect(await saves(page)).toEqual([["Borrador", "42.00"], ["Borrador", edited ? "43.00" : "42.00"]]);
    });
  }

  test("reintento propio rechazado: el siguiente intento tampoco se toma por ajeno", async ({ page }) => {
    await open(page, { mode: { save: "cut" } });
    await edit(page);
    await amount(page).fill("42");
    await saveDraft(page).click();
    await expect(top(page)).toContainText(UNCONFIRMED);
    await setMode(page, { save: "reject" });
    await saveDraft(page).click();
    await expect(top(page)).toContainText("Las líneas solo se editan mientras el cobro es Borrador.");
    await setMode(page, {});
    await saveDraft(page).click();
    await expect(page.getByText("Borrador #3 guardado")).toBeVisible();
    expect(await saves(page)).toHaveLength(3);
  });

  // Sobre el guardado propio ya confirmado: otra línea, u otro dato de cabecera.
  for (const [name, change] of [
    ["el importe", (page: Page) => storeAmount(page, "55.00")],
    ["la fecha", (page: Page) => setValues(page, 3, { fecha_cobro: "2026-11-09" })],
  ] as const) {
    test(`guardado sin respuesta y después otra sesión cambia ${name}: no se envía`, async ({ page }) => {
      await open(page, { mode: { save: "cutOnce" } });
      await edit(page);
      await amount(page).fill("42");
      await saveDraft(page).click();
      await expect(top(page)).toContainText(UNCONFIRMED);
      await expect(saveDraft(page)).toBeEnabled();
      await change(page);
      await saveDraft(page).click();
      await expectBlocked(page, [["Borrador", "42.00"]]);
    });
  }

  test("«Aplicar cobro» sin respuesta que sí se aplicó: lo dice sin esperar otro intento", async ({ page }) => {
    await open(page, { mode: { save: "cut" } });
    await edit(page);
    await apply(page).click();
    await expectBlocked(page, [["Aplicado", "100.00"]], NOT_DRAFT);
    await expect(top(page)).toContainText(UNCONFIRMED);
  });

  test("«Aplicar cobro» sin respuesta que se aplica después: el reintento no se envía", async ({ page }) => {
    await open(page, { mode: { save: "hold" } });
    await edit(page);
    await apply(page).click();
    await expect.poll(async () => (await saves(page)).length).toBe(1);
    await release(page, "save", 504);
    await expect(apply(page)).toBeEnabled();
    await setValues(page, 3, { estatus: "Aplicado", folio: "COB-3" });
    const cxcReads = (await state(page)).cxcReads;
    await apply(page).click();
    await expectBlocked(page, [["Aplicado", "100.00"]], NOT_DRAFT);
    // Aplicarlo movió los saldos: también se releen.
    await expect.poll(async () => (await state(page)).cxcReads).toBeGreaterThan(cxcReads);
  });

  test("si la lectura previa falla no se envía, no se da por incierto y se puede reintentar", async ({ page }) => {
    await open(page);
    await edit(page);
    await amount(page).fill("42");
    await setMode(page, { detail: "cut" });
    await saveDraft(page).click();
    await expect(top(page)).toContainText("No se envió ningún cambio. No se pudo consultar el cobro.");
    await expect(top(page)).not.toContainText(UNCONFIRMED);
    expect(await saves(page)).toEqual([]);
    await expect(amount(page)).toHaveValue("42");
    await setMode(page, {});
    await saveDraft(page).click();
    await expect(page.getByText("Borrador #3 guardado")).toBeVisible();
    expect(await saves(page)).toEqual([["Borrador", "42.00"]]);
  });

  test("si la lectura previa da 404 no se envía y se cierra con un solo aviso", async ({ page }) => {
    await open(page);
    await edit(page);
    await setMode(page, { detail: "missing" });
    await saveDraft(page).click();
    await expect(dialogs(page)).toHaveCount(0);
    await expect(gone(page, 3)).toHaveCount(1);
    await expect(page.getByText(/No se pudo consultar|No encontrado|No se envió/)).toHaveCount(0);
    expect(await saves(page)).toEqual([]);
  });

  test("si la lectura previa da 404 ya fuera de Cobros, también se avisa", async ({ page }) => {
    await open(page);
    await edit(page);
    await setMode(page, { detail: "hold" });
    await saveDraft(page).click();
    await settle(page);
    await page.evaluate(() => (window as unknown as HarnessWindow).__showList(false));
    await expect(page.getByText("Otra pantalla")).toBeVisible();
    await release(page, "detail", 404);
    await expect(gone(page, 3)).toBeVisible();
    // Nadie relee el cobro ahí: el aviso no se quita solo.
    await settle(page);
    await expect(gone(page, 3)).toHaveCount(1);
    expect(await saves(page)).toEqual([]);
  });

  test("si tras el 404 la relectura sí lo encuentra, el formulario sigue y dice que no se envió", async ({ page }) => {
    await open(page);
    await edit(page);
    await setMode(page, { detail: "hold" });
    await saveDraft(page).click();
    await settle(page);
    await release(page, "detail", 404);
    await expect(top(page)).toContainText("No se envió ningún cambio. No se pudo consultar el cobro.");
    await expect(gone(page, 3)).toHaveCount(0);
    await expect(saveDraft(page)).toBeEnabled();
    expect(await saves(page)).toEqual([]);
  });

  test("durante la lectura previa el guardado cuenta como en curso: no se cierra, y al volver se espera", async ({ page }) => {
    await open(page);
    await edit(page);
    await amount(page).fill("42");
    await setMode(page, { detail: "hold" });
    await saveDraft(page).click();
    await settle(page);
    await page.keyboard.press("Escape");
    await expect(dialogs(page)).toHaveCount(2);
    for (const shown of [false, true]) {
      await page.evaluate((next) => (window as unknown as HarnessWindow).__showList(next), shown);
      await settle(page);
    }
    await openAction(page, 3, "Editar");
    await expect(top(page)).toContainText("Todavía se está procesando un cambio anterior");
    await release(page, "detail");
    await expect(amount(page)).toHaveValue("42.00");
    expect(await saves(page)).toEqual([["Borrador", "42.00"]]);
  });

  for (const [button, estatus, done] of [
    ["Guardar borrador", "Borrador", "Borrador #3 guardado"],
    ["Aplicar cobro", "Aplicado", "Cobro COB-3 aplicado"],
  ]) {
    test(`sin cambios de por medio, «${button}» solo agrega una lectura`, async ({ page }) => {
      await open(page);
      await edit(page);
      await settle(page);
      const reads = await detailReads(page);
      await top(page).getByRole("button", { name: button }).click();
      await expect(page.getByText(done)).toBeVisible();
      await expect(dialogs(page)).toHaveCount(1);
      await settle(page);
      // La previa y la relectura del detalle, que ya existía.
      expect(await detailReads(page)).toBe(reads + 2);
      expect(await saves(page)).toEqual([[estatus, "100.00"]]);
    });
  }
});
