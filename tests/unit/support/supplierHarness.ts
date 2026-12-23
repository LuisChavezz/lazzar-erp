import { expect, type Page } from "@playwright/test";
import type { Supplier } from "@/src/features/suppliers/interfaces/supplier.interface";
import { bundleForBrowser } from "./browserBundle";

/**
 * Monta en Chromium las pantallas REALES de proveedores y de "Generar SM"
 * (EC-1173): solo se sustituyen el cliente HTTP y la navegación de Next. El
 * backend de mentira guarda lo que se escribe, filtra por `clasificacion` y
 * registra cada petición.
 */

const ORIGIN = "http://harness.test";

export const supplier = (values: Partial<Supplier> = {}): Supplier => ({
  id: 7,
  empresa: 1,
  codigo: "PROV00007",
  nombre: "TELAS DEL NORTE",
  razon_social: "TELAS DEL NORTE SA",
  rfc: "EKU9003173C9",
  email: "ventas@telas.test",
  telefono: "3312345678",
  contacto_principal: "ANA",
  dias_credito: 30,
  limite_credito: "1000.00",
  sat_regimen_fiscal: 1,
  sat_forma_pago: 2,
  sat_metodo_pago: 3,
  moneda: 4,
  es_proveedor_mp: false,
  es_proveedor_pt: false,
  es_bordador: false,
  es_maquilero: false,
  es_internacional: false,
  internacional_telas: false,
  internacional_avios: false,
  internacional_prendas: false,
  pais: "",
  tax_id: "",
  ...values,
});

/** Internacional completo, con el RFC genérico. */
export const internationalSupplier = (values: Partial<Supplier> = {}) =>
  supplier({
    es_internacional: true,
    internacional_telas: true,
    pais: "China",
    tax_id: "CN-1",
    rfc: "XEXX010101000",
    ...values,
  });

export type Screen =
  | { name: "list" }
  | { name: "detail"; id: number }
  | { name: "sm"; origen: "OP" | "OB" | "OR"; centroConfeccion?: number | null }
  | { name: "sm-filters"; centro?: number };

export interface SupplierSetup {
  screen: Screen;
  suppliers?: Supplier[];
  /** Ruta con query, p. ej. `/procurement/suppliers?clasificacion=es_bordador`. */
  url?: string;
  /** Cuerpo del 400 con que responde cualquier escritura. */
  writeError?: Record<string, unknown>;
  /** `false`: el backend rechaza cualquier RFC. */
  rfcValid?: boolean;
  /** Monedas del catálogo (por defecto, la del proveedor). */
  currencies?: number[];
  /** Lo que ya está en la caché al montar: `[llave, datos]`. */
  cache?: [QueryKey, unknown][];
  /** Permisos de la sesión (por defecto, todos los de proveedores de Compras). */
  permissions?: string[];
  /** Lo que responde el GET del detalle si difiere de `suppliers`: otros datos o un código de error. */
  detail?: DetailResponse;
  /** Deja en espera el GET del detalle hasta `settleDetail`. */
  holdDetail?: boolean;
}

type DetailResponse = Supplier | 404 | 500;
type QueryKey = (string | number | Record<string, unknown>)[];

interface HarnessWindow {
  __writes: { method: string; url: string; body: Record<string, unknown> }[];
  __gets: { url: string; params: Record<string, unknown> }[];
  __files: string[];
  __client: {
    setQueryData: (key: QueryKey, data: unknown) => void;
    invalidateQueries: (filters: { queryKey: QueryKey }) => Promise<void>;
    getQueryState: (key: QueryKey) => { data: unknown; isInvalidated: boolean } | undefined;
  };
  __settleDetail: (ok: boolean) => void;
  __setup: SupplierSetup;
}

export const writes = (page: Page) => page.evaluate(() => (window as unknown as HarnessWindow).__writes);
/** Parámetros de cada GET al listado de proveedores. */
export const supplierReads = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as HarnessWindow).__gets
      .filter((get) => get.url === "/terceros/proveedores/")
      .map((get) => get.params),
  );
export const verifiedRfcs = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as HarnessWindow).__gets
      .filter((get) => get.url === "/terceros/clientes/verificar-rfc/")
      .map((get) => get.params.rfc),
  );
/** Texto de cada archivo exportado. */
export const files = (page: Page) => page.evaluate(() => (window as unknown as HarnessWindow).__files);

const MAQUILA_KEYS = [["maquileros"], ["maquileros", "bordadores"]];

/** Deja en caché, frescas, las dos listas que usan los selectores de maquila. */
export const seedMaquilaLists = (page: Page) =>
  page.evaluate((keys) => {
    const client = (window as unknown as HarnessWindow).__client;
    keys.forEach((key) => client.setQueryData(key, []));
  }, MAQUILA_KEYS);

/** ¿Cada una quedó marcada para volver a pedirse? */
export const maquilaListsInvalidated = (page: Page) =>
  page.evaluate(
    (keys) => keys.map((key) => (window as unknown as HarnessWindow).__client.getQueryState(key)?.isInvalidated),
    MAQUILA_KEYS,
  );

/** Contenido de una entrada de la caché y si quedó marcada para volver a pedirse. */
export const cached = (page: Page, key: QueryKey) =>
  page.evaluate((queryKey) => {
    const state = (window as unknown as HarnessWindow).__client.getQueryState(queryKey);
    return { data: state?.data, isInvalidated: state?.isInvalidated };
  }, key);

export const seedCache = (page: Page, key: QueryKey, data: unknown) =>
  page.evaluate(([queryKey, value]) => {
    (window as unknown as HarnessWindow).__client.setQueryData(queryKey, value);
  }, [key, data] as [QueryKey, unknown]);

/** Responde el GET del detalle en espera (`holdDetail`): con el proveedor o con un fallo. */
export const settleDetail = (page: Page, ok: boolean) =>
  page.evaluate((success) => (window as unknown as HarnessWindow).__settleDetail(success), ok);

/** Cambia lo que responde el GET del detalle de aquí en adelante. */
export const setDetail = (page: Page, detail: DetailResponse) =>
  page.evaluate((value) => {
    (window as unknown as HarnessWindow).__setup.detail = value;
  }, detail);

/** Vuelve a pedir el detalle, como una invalidación de otra pantalla. */
export const refetchDetail = (page: Page, id = 7) =>
  page.evaluate(
    (supplierId) =>
      (window as unknown as HarnessWindow).__client.invalidateQueries({ queryKey: ["suppliers", supplierId] }),
    id,
  );

/** Cuántas veces se pidió el detalle. */
export const detailReads = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as HarnessWindow).__gets.filter((get) => /^\/terceros\/proveedores\/\d+\/$/.test(get.url)).length,
  );

const STUBS = {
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
    exports.useRouter = function () { return { push: function () {}, replace: function () {}, prefetch: function () {} }; };
    exports.useSearchParams = function () {
      return React.useSyncExternalStore(
        function (listener) { listeners.add(listener); return function () { listeners.delete(listener); }; },
        function () {
          if (last.search !== location.search) {
            last = { search: location.search, params: new URLSearchParams(location.search) };
          }
          return last.params;
        });
    };
  `,
  "@/src/api/v1.api": `
    exports.v1_api = {
      get: function (url, config) { return window.__get(url, (config && config.params) || {}); },
      post: function (url, body) { return window.__write("post", url, body); },
      put: function (url, body) { return window.__write("put", url, body); },
      patch: function (url, body) { return window.__write("patch", url, body); },
      delete: function (url) { return window.__write("delete", url, null); }
    };
  `,
  "@/src/features/auth/components/SessionRecoveryProvider": `
    exports.useSessionRecovery = function () { return { phase: "idle", retry: function () {} }; };
  `,
  // react-pdf no se empaqueta: el "PDF" es el JSON de sus filas.
  "@/src/utils/listPdfBlob": `
    exports.listPdfWidths = function (weights) { return weights.map(String); };
    exports.standardListPdfProps = function (props) { return props; };
    exports.generateListPdfBlob = function (props) { return Promise.resolve(new Blob([JSON.stringify(props.rows)])); };
  `,
  "@/src/utils/downloadBlob": `
    exports.downloadBlob = function (blob) {
      blob.text().then(function (text) { window.__files.push(text); });
    };
  `,
};

const HARNESS = `
  var modules = window.__modules, setup = window.__setup;
  var h = modules[0].createElement, Query = modules[2], AxiosError = modules[7].AxiosError;
  var rows = setup.suppliers;
  window.__writes = []; window.__gets = []; window.__files = [];
  var ok = function (data) { return Promise.resolve({ data: JSON.parse(JSON.stringify(data)) }); };
  window.__get = function (url, params) {
    window.__gets.push({ url: url, params: Object.assign({}, params) });
    if (url === "/terceros/proveedores/") {
      var found = rows.filter(function (row) {
        if (params.es_maquilero && !row.es_maquilero) return false;
        return !params.clasificacion || params.clasificacion.split(",").some(function (type) { return row[type]; });
      });
      return ok(params.limit === undefined ? found : { count: found.length, next: null, previous: null, results: found });
    }
    if (url === "/terceros/clientes/verificar-rfc/") {
      return ok({ rfc: params.rfc, valido: setup.rfcValid !== false, error: null, formato_verificado: true });
    }
    if (url === "/nucleo/monedas/") {
      return ok((setup.currencies || [4]).map(function (id) {
        return { id: id, codigo_iso: "MXN", nombre: "Peso", activo: true };
      }));
    }
    if (url === "/nucleo/sat/catalogos/") {
      return ok({
        regimenes_fiscales: [{ id_sat_regimen_fiscal: 1, codigo: "601", descripcion: "General" }],
        formas_pago: [{ id_sat_forma_pago: 2, codigo: "03", descripcion: "Transferencia" }],
        metodos_pago: [{ id_sat_metodo_pago: 3, codigo: "PUE", descripcion: "Una exhibición" }],
        usos_cfdi: []
      });
    }
    var one = /^\\/terceros\\/proveedores\\/(\\d+)\\/$/.exec(url);
    var row = one && rows.find(function (item) { return item.id === Number(one[1]); });
    if (row && typeof setup.detail === "number") {
      return Promise.reject(new AxiosError("Falla", "ERR", undefined, undefined,
        { status: setup.detail, data: { detail: "x" }, statusText: "", headers: {}, config: {} }));
    }
    if (row && setup.detail) row = setup.detail;
    if (row && setup.holdDetail) {
      // Una sola respuesta para todos los intentos: el hook reintenta un fallo.
      var settled = window.__settled = window.__settled || new Promise(function (resolve) {
        window.__settleDetail = resolve;
      });
      return settled.then(function (success) {
        return success ? ok(row) : Promise.reject(new Error("Falla el detalle"));
      });
    }
    return row ? ok(row) : Promise.reject(new Error("Sin respuesta para " + url));
  };
  window.__write = function (method, url, body) {
    window.__writes.push({ method: method, url: url, body: body });
    if (setup.writeError) {
      return Promise.reject(new AxiosError("400", "ERR_BAD_REQUEST", undefined, undefined,
        { status: 400, data: setup.writeError, statusText: "", headers: {}, config: {} }));
    }
    var id = Number((/(\\d+)\\/$/.exec(url) || [])[1]);
    if (url.indexOf("/terceros/proveedores/") !== 0) return ok(Object.assign({ id: 1 }, body));
    if (method === "delete") { rows = rows.filter(function (row) { return row.id !== id; }); return ok({}); }
    if (method === "post") {
      var created = Object.assign({ id: 900, codigo: "PROV00900" }, body);
      rows = rows.concat(created);
      return ok(created);
    }
    if (typeof setup.detail === "object") {
      var current = setup.detail;
      rows = rows.map(function (row) { return row.id === id ? current : row; });
      setup.detail = undefined;
    }
    rows = rows.map(function (row) { return row.id === id ? Object.assign({}, row, body) : row; });
    return ok(rows.find(function (row) { return row.id === id; }));
  };
  var client = window.__client = new Query.QueryClient({
    defaultOptions: { queries: { staleTime: 900000, retry: false, refetchOnWindowFocus: false } }
  });
  (setup.cache || []).forEach(function (entry) { client.setQueryData(entry[0], entry[1]); });
  var session = { expires: "2099-01-01T00:00:00.000Z", user: { id: "1", empresa: 1, role: "user", permissions: setup.permissions || [
    "R-COMPRAS-PROV", "C-COMPRAS-PROV", "E-COMPRAS-PROV", "D-COMPRAS-PROV"
  ], is_admin_empresa: false, is_superuser: false } };
  var screen = setup.screen, noop = function () {};
  var props = {
    list: {},
    detail: { supplierId: String(screen.id) },
    sm: {
      origen: screen.origen, yaEnviadas: 0, open: true, onClose: noop,
      seed: { origen: screen.origen, ordenId: 50, centroConfeccion: screen.centroConfeccion || null,
        precioSugerido: null, renglones: [{ detalleId: 501, descripcion: "PLAYERA", cantidad: 10 }] }
    },
    "sm-filters": {
      filters: screen.centro ? { centro_confeccion: screen.centro } : {}, setFilter: noop,
      hasActiveFilters: false, onClearFilters: noop, opFolioFromRows: null, rowsLoaded: true
    }
  }[screen.name];
  var Screen = modules[6][setup.exportName];
  window.__modules[1].createRoot(document.getElementById("root")).render(
    h(modules[5].Theme, null,
      h(modules[3].SessionProvider, { session: session, refetchOnWindowFocus: false },
        h(Query.QueryClientProvider, { client: client }, h(Screen, props), h(modules[4].Toaster)))));
`;

const SCREENS: Record<Screen["name"], { module: string; exportName: string }> = {
  list: { module: "@/src/features/suppliers/components/SupplierList", exportName: "default" },
  detail: { module: "@/src/features/suppliers/components/SupplierDetailContent", exportName: "SupplierDetailContent" },
  sm: {
    module: "@/src/features/maquila-outputs/components/GenerarSalidaMaquilaDialog",
    exportName: "GenerarSalidaMaquilaDialog",
  },
  "sm-filters": {
    module: "@/src/features/maquila-outputs/components/SalidasMaquilaFilters",
    exportName: "SalidasMaquilaFilters",
  },
};

const scripts: Partial<Record<Screen["name"], string>> = {};

export const openSuppliers = async (page: Page, setup: SupplierSetup) => {
  const { module, exportName } = SCREENS[setup.screen.name];
  const script = (scripts[setup.screen.name] ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "next-auth/react",
      "react-hot-toast",
      "@radix-ui/themes",
      module,
      "axios",
    ],
    { aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" }, stubs: STUBS },
  ));
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${inline(
    `window.__setup = ${JSON.stringify({ suppliers: [], ...setup, exportName })};`,
  )}${inline(script)}${inline(HARNESS)}</body></html>`;
  await page.route(`${ORIGIN}/**`, (route) =>
    route.request().url().includes("/api/auth/")
      ? route.fulfill({ status: 200, contentType: "application/json", body: "{}" })
      : route.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
  const loadErrors: string[] = [];
  page.on("pageerror", (error) => loadErrors.push(error.message));
  await page.goto(`${ORIGIN}${setup.url ?? "/procurement/suppliers"}`);
  expect(loadErrors).toEqual([]);
};
