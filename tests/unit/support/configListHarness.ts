import { expect, type Page } from "@playwright/test";
import { bundleForBrowser } from "./browserBundle";

/**
 * Monta en Chromium las listas REALES de Configuración (tabla, diálogo,
 * formulario y hooks) de monedas, series y usuarios, con la red sustituida
 * (EC-1170). Deja a la vista lo que se ve y lo que se envía.
 */

export type BranchesMode = "ok" | "fail" | "hold";
export type ConfigList = "currencies" | "series" | "users";
export interface ConfigListSetup {
  list: ConfigList;
  /** Filas que devuelve el listado. */
  rows?: Record<string, unknown>[];
  /** Ids de las sucursales de `mis-sucursales/`. */
  branches?: number[];
  mode?: BranchesMode;
  /** Sucursal del workspace; `null` = sin sucursal. */
  workspace?: number | null;
}
interface HarnessWindow {
  __writes: { method: string; url: string; body: Record<string, unknown> }[];
  __held: (() => void)[];
  __net: { rows: Record<string, unknown>[]; reject: unknown; status: number; hold: boolean; holdList: boolean };
  __client: { invalidateQueries: () => Promise<void> };
}

const ORIGIN = "http://harness.test";

const LISTS: Record<ConfigList, { url: string; module: string }> = {
  currencies: { url: "/nucleo/monedas/", module: "@/src/features/currency/components/CurrencyList" },
  series: { url: "/nucleo/series-folios/", module: "@/src/features/series-folios/components/SerieFolioList" },
  users: { url: "/usuarios/", module: "@/src/features/users/components/UserList" },
};

const STUBS = {
  "next/link": `exports.__esModule = true; exports.default = "a";`,
  "next/navigation": `
    exports.usePathname = function () { return "/config"; };
    exports.useRouter = function () { return { push: function () {}, replace: function () {} }; };
    exports.useSearchParams = function () { return new URLSearchParams(); };
  `,
  "@/src/features/auth/components/SessionRecoveryProvider": `
    exports.useSessionRecovery = function () { return { phase: "idle", retry: function () {} }; };
  `,
  "@/src/api/v1.api": `
    var axios = require("axios");
    var net = function () { return window.__net; };
    var branchRows = function () {
      return { data: net().branches.map(function (id) {
        return { id: id, codigo: "S" + id, nombre: "Sucursal " + id };
      }) };
    };
    var write = function (method) {
      return function (url, body) {
        window.__writes.push({ method: method, url: url, body: body });
        var answer = function () {
          if (net().status === 0) return Promise.reject(new axios.AxiosError("Network Error", "ERR_NETWORK", {}, {}));
          if (net().reject) {
            return Promise.reject(new axios.AxiosError("error", "ERR_BAD_REQUEST", {}, {}, { status: net().status, data: net().reject }));
          }
          if (method !== "PATCH") return Promise.resolve({ data: body });
          // Como el backend: aplica lo enviado a la fila de la URL y la devuelve entera.
          var key = url.split("/").filter(Boolean).pop();
          var saved = body;
          net().rows = net().rows.map(function (row) {
            if (String(row.codigo_iso || row.id_serie_folio || row.id) !== key) return row;
            return (saved = Object.assign({}, row, body));
          });
          return Promise.resolve({ data: saved });
        };
        if (!net().hold) return answer();
        return new Promise(function (resolve) { window.__held.push(function () { resolve(answer()); }); });
      };
    };
    exports.v1_api = {
      get: function (url) {
        if (url === net().url && net().holdList) return new Promise(function () {});
        if (url === net().url) return Promise.resolve({ data: net().rows });
        if (url === "/seguridad/roles/") {
          return Promise.resolve({ data: [{ id: 5, nombre: "Ventas", estatus: "activo" }] });
        }
        if (url.indexOf("/nucleo/mis-sucursales/") !== 0) return Promise.reject(new Error("Sin respuesta para " + url));
        if (net().mode === "fail") return Promise.reject(new Error("500"));
        if (net().mode === "hold") {
          return new Promise(function (resolve) { window.__held.push(function () { resolve(branchRows()); }); });
        }
        return Promise.resolve(branchRows());
      },
      post: write("POST"), put: write("PUT"), patch: write("PATCH"), delete: write("DELETE"),
    };
  `,
};

const harness = ({ list, rows = [], branches = [1, 2], mode = "ok", workspace = 2 }: ConfigListSetup) => `
  var h = window.__modules[0].createElement;
  var Query = window.__modules[2];
  window.__writes = [];
  window.__held = [];
  window.__net = ${JSON.stringify({ url: LISTS[list].url, rows, branches, mode, reject: null, status: 400, hold: false, holdList: false })};
  var client = window.__client = new Query.QueryClient({
    defaultOptions: { queries: { staleTime: 900000, retry: false, refetchOnWindowFocus: false } }
  });
  window.__modules[7].useWorkspaceStore.setState({ selectedBranch: ${
    workspace === null ? "null" : `{ id: ${workspace}, codigo: "S${workspace}", nombre: "Sucursal ${workspace}" }`
  } });
  var session = { expires: "2099-01-01T00:00:00.000Z", user: { id: "1", role: "admin", empresa: 1, permissions: [] } };
  window.__modules[1].createRoot(document.getElementById("root")).render(
    h(window.__modules[5].Theme, null,
      h(window.__modules[3].SessionProvider, { session: session, refetchOnWindowFocus: false },
        h(Query.QueryClientProvider, { client: client },
          h(window.__modules[6].default), h(window.__modules[4].Toaster)))));
`;

const scripts: Partial<Record<ConfigList, string>> = {};

export const openConfigList = async (page: Page, setup: ConfigListSetup) => {
  const script = (scripts[setup.list] ??= bundleForBrowser(
    [
      "react",
      "react-dom/client",
      "@tanstack/react-query",
      "next-auth/react",
      "react-hot-toast",
      "@radix-ui/themes",
      LISTS[setup.list].module,
      "@/src/features/workspace/store/workspace.store",
    ],
    { aliases: { axios: "node_modules/axios/dist/browser/axios.cjs" }, stubs: STUBS },
  ));
  const inline = (code: string) => `<script>${code.replaceAll("</script", "<\\/script")}</script>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div>${inline(
    script,
  )}${inline(harness(setup))}</body></html>`;
  await page.route(`${ORIGIN}/**`, (route) =>
    route.request().url().includes("/api/auth/")
      ? route.fulfill({ status: 200, contentType: "application/json", body: "{}" })
      : route.fulfill({ status: 200, contentType: "text/html", body: html }),
  );
  await page.goto(`${ORIGIN}/config`);
};

/** Abre la edición de una fila de la lista (la primera, por omisión). */
export const openEdit = async (page: Page, row = 0) => {
  await page.locator("tbody tr").nth(row).getByRole("button").last().click();
  await page.getByRole("menuitem", { name: "Editar" }).click();
  await expect(submitButton(page)).toBeVisible();
};

export const openCreate = async (page: Page, buttonName: string) => {
  await page.getByRole("button", { name: buttonName }).click();
  await expect(submitButton(page)).toBeVisible();
};

const submitButton = (page: Page) => page.locator("form button[type=submit]");
export const submit = (page: Page) => submitButton(page).click();

export const field = (page: Page, name: string) => page.locator(`form [name="${name}"]`);
/** El error que `FormInput` pinta bajo ese campo. */
export const errorOf = (page: Page, name: string) => field(page, name).locator("xpath=../following-sibling::p");

export const fillAll = async (page: Page, values: Record<string, string>) => {
  for (const [name, value] of Object.entries(values)) await field(page, name).fill(value);
};

export const writes = (page: Page) => page.evaluate(() => (window as unknown as HarnessWindow).__writes);

/** El cuerpo de la única escritura enviada. */
export const onlyBody = async (page: Page) => {
  await expect.poll(async () => (await writes(page)).length).toBe(1);
  return (await writes(page))[0].body;
};

/** Envía y comprueba que cada campo muestra su error y no salió ninguna petición. */
export const expectBlocked = async (page: Page, errors: Record<string, string>) => {
  await submit(page);
  for (const [name, message] of Object.entries(errors)) await expect(errorOf(page, name)).toHaveText(message);
  await expect(submitButton(page)).toBeEnabled();
  expect(await writes(page)).toEqual([]);
};

/**
 * Cambia lo que responde la red: las filas del listado, el rechazo de las
 * escrituras (`reject` con `status`; `status: 0` es una falla de red) o si se
 * retienen hasta `releaseHeld` (`hold`). Con `holdList`, el listado deja de
 * responder: lo que se vea después sale de la caché.
 */
export const setNet = (page: Page, patch: Partial<HarnessWindow["__net"]>) =>
  page.evaluate((next) => {
    Object.assign((window as unknown as HarnessWindow).__net, next);
  }, patch);

/** Vuelve a pedir el listado, como tras una reconexión o el guardado de otra vista. */
export const refetchList = (page: Page) =>
  page.evaluate(() => (window as unknown as HarnessWindow).__client.invalidateQueries());

/** Responde las peticiones retenidas: sucursales (`mode: "hold"`) o escrituras (`hold`). */
export const releaseHeld = (page: Page) =>
  page.evaluate(() => (window as unknown as HarnessWindow).__held.splice(0).forEach((go) => go()));

/** Las filas que tiene guardadas el backend simulado. */
export const storedRows = (page: Page) =>
  page.evaluate(() => (window as unknown as HarnessWindow).__net.rows);
