import type { Page } from "@playwright/test";
import { bundleForBrowser } from "./browserBundle";

/**
 * Asistentes de lista de materiales (alta de BOM y alta de SKU de muestra) y la
 * edición de una BOM, con sus componentes y hooks REALES en Chromium. Solo se
 * sustituyen `v1_api` (un backend en memoria que anota cada petición), la sesión
 * con su empresa, `next/link` y `next/navigation`.
 *
 * Catálogo: SHIFON (#1) con NEGRO (901, con existencia) y GRIS (902, sin
 * existencia); GABARDINA (#2) sin colores activos; HILO (#3) con un solo color.
 */

const STUBS = {
  "next-auth/react": `
    exports.useSession = function () {
      return { data: { user: { role: "user", permissions: window.__permissions } }, status: "authenticated" };
    };
  `,
  "next/link": `
    var React = require("react");
    exports.__esModule = true;
    exports.default = function (props) { return React.createElement("a", props); };
  `,
  "next/navigation": `
    var params = new URLSearchParams();
    exports.usePathname = function () { return "/"; };
    exports.useSearchParams = function () { return params; };
    exports.useRouter = function () { return { push: function () {}, replace: function () {} }; };
  `,
  "@/src/features/workspace/hooks/useSessionCompany": `
    exports.useSessionCompany = function () { return { status: "ready", companyId: 1 }; };
    exports.useSessionCompanyId = function () { return 1; };
  `,
  "@/src/api/v1.api": `
    var material = function (id, nombre) {
      return { id: id, nombre: nombre, codigo: "C" + id, cod_proscai: "", descripcion: "", activo: true,
        unidad_id: 12, unidad_nombre: "Metro", unidad_abreviatura: "m", tipo: 2, categoria_producto: null };
    };
    var variant = function (id, producto, color) {
      return { id: id, producto: producto, color_nombre: color, activo: true, sku: "V" + id };
    };
    var materials = [material(1, "SHIFON"), material(2, "GABARDINA"), material(3, "HILO")];
    var variants = [variant(901, 1, "NEGRO"), variant(902, 1, "GRIS"), variant(903, 3, "ROJO")];
    var page = function (results) { return { count: results.length, next: null, previous: null, results: results }; };
    window.__requests = [];
    window.__savedBom = window.__savedBom || [];
    window.__fail = window.__fail || {};
    var reply = function (data) { return Promise.resolve({ data: data }); };
    var get = function (url, config) {
      var params = (config && config.params) || {};
      window.__requests.push({ method: "get", url: url, params: params });
      if (url.indexOf("/catalogo/producto/selector/") === 0) return reply(page(materials));
      if (url === "/catalogo/producto-variante/") {
        if (window.__fail.colors) return Promise.reject(new Error("sin red"));
        if (window.__holdColors) return new Promise(function () {});
        if (params.producto === undefined) return reply(page(variants));
        var ids = String(params.producto).split(",").map(Number);
        return reply(page(variants.filter(function (v) { return ids.indexOf(v.producto) >= 0; })));
      }
      if (url.indexOf("/inventarios/existencias/") === 0) {
        if (window.__fail.stock) return Promise.reject(new Error("sin red"));
        var id = Number(new URLSearchParams(url.split("?")[1]).get("producto_variante_id"));
        return reply(id === 902 ? [{ cantidad: "0.0000" }] : [{ cantidad: "0.0000" }, { cantidad: "5.5000" }]);
      }
      if (url.indexOf("/produccion/lista-material") === 0) {
        // La primera lectura es la de la pantalla; las demás ven lo que cambió después.
        window.__bomReads = (window.__bomReads || 0) + 1;
        if (window.__bomReads > 1 && window.__holdFreshBom) {
          return new Promise(function (resolve, reject) {
            window.__heldBoms.push(function (bom) { if (bom) resolve({ data: bom }); else reject(new Error("sin red")); });
          });
        }
        if (window.__bomReads > 1 && window.__fail.freshBom) return Promise.reject(new Error("sin red"));
        return reply(window.__bomReads > 1 && window.__freshBom ? window.__freshBom : window.__savedBom);
      }
      if (/unidad/.test(url)) return reply([{ id: 12, clave: "MTR", nombre: "Metro", activo: true }]);
      if (/color/.test(url)) return reply([]);
      return reply([]);
    };
    var write = function (method) { return function (url, body) {
      window.__requests.push({ method: method, url: url, body: JSON.parse(JSON.stringify(body)) });
      if (window.__postError) {
        var axios = require("axios");
        var response = { status: 400, statusText: "", headers: {}, config: {}, data: window.__postError };
        return Promise.reject(new axios.AxiosError("Request failed", "ERR_BAD_REQUEST", undefined, undefined, response));
      }
      return reply([]);
    }; };
    exports.v1_api = { get: get, post: write("post"), patch: write("patch") };
  `,
};

const ORIGIN = "http://harness.test";
const scripts = new Map<string, string>();

/** Lo que cambia el backend falso; se fija antes de montar. */
export interface WizardBackend {
  savedBom?: unknown[];
  /** Lo que responde la BOM desde la segunda lectura. */
  freshBom?: unknown[];
  permissions?: string[];
  postError?: unknown;
  fail?: { colors?: boolean; stock?: boolean; freshBom?: boolean };
  holdColors?: boolean;
  /** Las lecturas de la BOM desde la segunda esperan a `answerFreshBom`. */
  holdFreshBom?: boolean;
}

/** Monta `component` (exportado por `modulePath`) con `props` (código JS). */
export const mountWizard = async (
  page: Page,
  {
    modulePath,
    component,
    props,
    style = "",
    toaster = false,
  }: {
    modulePath: string;
    component: string;
    props: string;
    style?: string;
    /** Pinta también los toasts. */
    toaster?: boolean;
  },
  backend: WizardBackend = {},
) => {
  let script = scripts.get(modulePath);
  if (!script) {
    script = bundleForBrowser(
      ["react", "react-dom/client", "@radix-ui/themes", "@tanstack/react-query", modulePath, "react-hot-toast"],
      { aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" }, stubs: STUBS },
    );
    scripts.set(modulePath, script);
  }
  const setup = `
    window.__savedBom = ${JSON.stringify(backend.savedBom ?? [])};
    window.__freshBom = ${JSON.stringify(backend.freshBom ?? null)};
    window.__permissions = ${JSON.stringify(backend.permissions ?? [])};
    window.__postError = ${JSON.stringify(backend.postError ?? null)};
    window.__fail = ${JSON.stringify(backend.fail ?? {})};
    window.__holdColors = ${Boolean(backend.holdColors)};
    window.__holdFreshBom = ${Boolean(backend.holdFreshBom)};
    window.__heldBoms = [];
    window.__done = 0;
  `;
  const mount = `
    var React = window.__modules[0];
    var h = React.createElement;
    var Query = window.__modules[3];
    var client = new Query.QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 900000 } } });
    window.__modules[1].createRoot(document.getElementById("root")).render(
      h(window.__modules[2].Theme, null,
        h(Query.QueryClientProvider, { client: client }, h(window.__modules[4].${component}, ${props}))${
          toaster ? ", h(window.__modules[5].Toaster)" : ""
        }));
  `;
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>${style}</style></head><body><div id="root"></div>${[
    setup,
    script,
    mount,
  ]
    .map(inline)
    .join("")}</body></html>`;
  await page.route(`${ORIGIN}/**`, (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
  await page.goto(`${ORIGIN}/`);
};

export interface WizardRequest {
  method: "get" | "post" | "patch";
  url: string;
  params?: Record<string, unknown>;
  body?: Record<string, unknown> & { materia_prima_detalle: Record<string, unknown>[] };
}

export const requestsOf = (page: Page): Promise<WizardRequest[]> =>
  page.evaluate(() => (window as unknown as { __requests: WizardRequest[] }).__requests);

/** Responde la lectura retenida `index` (`holdFreshBom`), o la hace fallar con `null`. */
export const answerFreshBom = async (page: Page, index: number, bom: unknown[] | null) => {
  await page.waitForFunction(
    (i) => (window as unknown as { __heldBoms: unknown[] }).__heldBoms.length > i,
    index,
  );
  await page.evaluate(
    async ([i, data]) => {
      (window as unknown as { __heldBoms: ((bom: unknown[] | null) => void)[] }).__heldBoms[i](data);
      // Deja correr lo que haga la app con la respuesta antes de comprobarlo.
      await new Promise((resolve) => setTimeout(resolve, 100));
    },
    [index, bom] as const,
  );
};

/** Cuerpo del último POST o PATCH; falla si no hubo. */
export const lastPost = async (page: Page) => {
  const write = (await requestsOf(page)).findLast((request) => request.method !== "get");
  if (!write?.body) throw new Error("No se envió nada");
  return write.body;
};

/** Paso 1: marca (o desmarca) estos materiales y continúa. */
export const pickMaterials = async (page: Page, names: string[]) => {
  for (const name of names) await page.getByRole("button", { name: new RegExp(`^${name}`) }).click();
  await page.getByRole("button", { name: "Continuar" }).click();
};

/** Select de color del renglón `row` (base 1). */
export const colorSelect = (page: Page, material: string, row: number) =>
  page.getByRole("combobox", { name: `Color de ${material}, renglón ${row}` });

export const addColor = (page: Page, material: string) =>
  page.getByRole("button", { name: `Agregar otro color de ${material}` });
